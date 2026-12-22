import { test } from "node:test";
import assert from "node:assert/strict";
import { createLocalInterviewer } from "../../web/local-interviewer.js";

test("local interviewer uses current code, serializes turns and releases its model", async () => {
  let code = "starter";
  const prompts = [];
  const transcript = [];
  let destroyed = 0;
  const model = {
    create: async () => ({
      prompt: async (text) => {
        prompts.push(text);
        return "Explain the complexity.";
      },
      destroy: () => {
        destroyed++;
      },
    }),
  };
  const agent = createLocalInterviewer({
    model,
    snapshot: () => ({ code, language: "python", problem: { title: "Pairs" } }),
    transcript: (speaker, text) => transcript.push({ speaker, text }),
  });
  await agent.prepare();
  await agent.start();
  code = "return answer";
  await Promise.all([
    agent.reply("I use a hash map"),
    agent.reply("It is linear"),
  ]);
  assert.equal(prompts.length, 3);
  assert.match(prompts[1], /return answer/);
  assert.match(prompts[2], /It is linear/);
  assert.equal(
    transcript.filter((row) => row.speaker === "candidate").length,
    2,
  );
  agent.dispose();
  assert.equal(destroyed, 3, "every model context must be released");
  await assert.rejects(agent.reply("late"), /ended/);
});

test("late model output after disposal cannot speak or enter the transcript", async () => {
  let resolve;
  const transcript = [];
  const agent = createLocalInterviewer({
    model: {
      create: async () => ({
        prompt: () =>
          new Promise((done) => {
            resolve = done;
          }),
        destroy() {},
      }),
    },
    snapshot: () => ({}),
    transcript: (...args) => transcript.push(args),
  });
  await agent.prepare();
  const pending = agent.start();
  await new Promise((done) => setTimeout(done, 0));
  agent.dispose();
  resolve("late greeting");
  await assert.rejects(pending, /ended/);
  assert.deepEqual(transcript, []);
});

test("local grading repairs prohibited feedback before publishing a report", async () => {
  let assessments = 0;
  const agent = createLocalInterviewer({
    model: {
      create: async () => ({
        destroy() {},
        prompt: async (prompt) => {
          if (!prompt.includes("The interview is finished"))
            return "Try looking up a complement.";
          assessments++;
          return JSON.stringify({
            codingScore: 65,
            communicationScore: 60,
            decision: "NO_HIRE",
            summary:
              assessments === 1
                ? "A minor audio issue affected communication."
                : "The explanation identifies a complement lookup.",
          });
        },
      }),
    },
    snapshot: () => ({ code: "return answer;" }),
  });
  await agent.reply("Can I get a hint about the lookup?");
  const report = await agent.finish();
  assert.equal(assessments, 2);
  assert.doesNotMatch(report.summary, /audio issue/);
  assert.equal(report.hintsUsed, 1);
  agent.dispose();
});
