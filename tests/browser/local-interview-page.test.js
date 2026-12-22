import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_RUNTIME_CONFIG,
  launchChromium,
  startStaticServer,
} from "./source.js";
import { openInterview, grant } from "./interview-fixture.js";

let browser;
let server;
let base;
before(async () => {
  browser = await launchChromium();
  ({ server, base } = await startStaticServer({
    runtimeConfig: DEFAULT_RUNTIME_CONFIG,
  }));
});
after(async () => {
  await browser?.close();
  await new Promise((done) => server.close(done));
});

function fakeModel() {
  window.localPrompts = [];
  window.destroyedModels = 0;
  window.LanguageModel = {
    availability: async () => "available",
    create: async () => ({
      destroy: () => {
        window.destroyedModels++;
      },
      prompt: async (prompt) => {
        window.localPrompts.push(prompt);
        if (prompt.includes("interview is finished")) {
          if (window.invalidLocalReport) return "not JSON";
          return JSON.stringify({
            codingScore: 80,
            communicationScore: 75,
            decision: "HIRE",
            summary:
              "The candidate explained the map lookup and avoided reusing an index.",
            codingFeedback: {
              strengths: ["Checks the complement before insertion"],
              improvements: [],
            },
            communicationFeedback: {
              strengths: ["Explains linear complexity"],
              improvements: [],
            },
          });
        }
        return "How would you avoid reusing the same transaction?";
      },
    }),
  };
}

async function pageFor(t, model = fakeModel) {
  if (!browser) {
    t.skip("playwright chromium unavailable");
    return null;
  }
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.addInitScript(model);
  return openInterview(
    { browser, base },
    t,
    "problem=chargeback-pair-match&language=javascript&interviewer=local&loop=coding_only",
    (route) =>
      route.fulfill({
        json: { ...grant("chargeback-pair-match", "local-test"), guest: true },
      }),
    context,
    { signedIn: false, loginRequired: false },
  );
}

async function start(page) {
  await page.locator("#audio-heard").click();
  await page.locator("#camera-skip").click();
  await page.locator("#audio-check-join").click();
  await page.waitForFunction(() => window.localPrompts.length === 1);
  await page.waitForFunction(
    () => !document.querySelector("[data-local-ai-input]").disabled,
  );
}

test("local practice connects, observes code and real tests, and saves its model report", async (t) => {
  const page = await pageFor(t);
  if (!page) return;
  await start(page);
  assert.equal(await page.evaluate(() => window.roomJoins.length), 1);
  await page
    .locator("#editor")
    .fill(
      "function matchDisputedCharge(nums, target) { const seen = new Map(); for (let i = 0; i < nums.length; i++) { if (seen.has(target-nums[i])) return [seen.get(target-nums[i]), i]; seen.set(nums[i], i); } return []; }",
    );
  await page
    .locator("[data-local-ai-input]")
    .fill("I use a map for linear time and check before insertion.");
  await page.getByRole("button", { name: "Send to Jim", exact: true }).click();
  await page.waitForFunction(() => window.localPrompts.length === 2);
  assert.match(
    await page.evaluate(() => window.localPrompts[1]),
    /const seen = new Map/,
  );
  await page.locator("#run-tests").click();
  await page.waitForFunction(() => window.localPrompts.length === 3);
  assert.match(await page.evaluate(() => window.localPrompts[2]), /"passed":/);
  await page.locator("#end").click();
  await page.locator("#report-modal").waitFor({ state: "visible" });
  assert.match(
    await page.locator("#report-modal").innerText(),
    /Local AI practice feedback/,
  );
  await page.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem("codetrial_history") || "[]").length ===
      1,
  );
  assert.equal(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("codetrial_history"))[0].report
          .codingScore,
    ),
    80,
  );
  assert.equal(
    await page.evaluate(() =>
      window.acquiredTracks.every((track) => track.readyState === "ended"),
    ),
    true,
  );
});

test("a missing local model holds preflight and never requests a LiveKit room", async (t) => {
  const page = await pageFor(t, () => {
    delete window.LanguageModel;
  });
  if (!page) return;
  await page.locator("#audio-heard").click();
  await page.locator("#camera-skip").click();
  await page.locator("#audio-check-join").click();
  await page.waitForFunction(() =>
    document
      .querySelector("#audio-check-status")
      .textContent.includes("local AI is not enabled"),
  );
  assert.equal(await page.locator("#audio-check").isVisible(), true);
  assert.equal(await page.evaluate(() => window.roomJoins.length), 0);
});

test("invalid local grading offers retry and does not save fabricated scores", async (t) => {
  const page = await pageFor(t);
  if (!page) return;
  await start(page);
  await page.evaluate(() => {
    window.invalidLocalReport = true;
  });
  await page.locator("#end").click();
  await page
    .getByRole("button", { name: "Retry local report", exact: true })
    .waitFor();
  assert.equal(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("codetrial_history") || "[]").length,
    ),
    0,
  );
  await page.evaluate(() => {
    window.invalidLocalReport = false;
  });
  await page
    .getByRole("button", { name: "Retry local report", exact: true })
    .click();
  await page.locator("#report-modal").waitFor({ state: "visible" });
  assert.match(
    await page.locator("#report-modal").innerText(),
    /Local AI practice feedback/,
  );
});

test("local mode refuses a server that would also dispatch a billed Gemini agent", async (t) => {
  const page = await pageFor(t);
  if (!page) return;
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: { signedIn: false, loginRequired: false, candidateVideo: false },
    }),
  );
  await page.locator("#audio-heard").click();
  await page.locator("#camera-skip").click();
  await page.locator("#audio-check-join").click();
  await page.waitForFunction(() =>
    document
      .querySelector("#audio-check-status")
      .textContent.includes("also hosts a Gemini interviewer"),
  );
  assert.equal(await page.evaluate(() => window.roomJoins.length), 0);
  assert.equal(await page.evaluate(() => window.localPrompts.length), 0);
});

test("local controls keep the problem, transcript and end button reachable on a laptop", async (t) => {
  const page = await pageFor(t);
  if (!page) return;
  await page.setViewportSize({ width: 1280, height: 720 });
  await start(page);
  await page.locator("#problem-tab").click();
  assert.equal(await page.locator("#problem-panel").isVisible(), true);
  assert.equal(await page.locator("#local-ai-panel").isVisible(), false);
  await page.locator("#transcript-tab").click();
  assert.equal(await page.locator("#transcript-panel").isVisible(), true);
  await page.getByRole("button", { name: "Local AI", exact: true }).click();
  assert.equal(await page.locator("[data-local-ai-input]").isVisible(), true);
  const end = await page.locator("#end").boundingBox();
  assert.ok(end.y >= 0 && end.y + end.height <= 720);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    true,
  );
});
