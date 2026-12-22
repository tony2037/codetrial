import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeReport } from "../../web/lib.js";
import { reportMarkup, reportMarkdown } from "../../web/render.js";
import { parseLocalReport } from "../../web/local-report.js";

test("local report rejects missing scores and never invents communication evidence", () => {
  assert.throws(() => parseLocalReport('{"summary":"fine"}', true), /valid/);
  const raw = JSON.stringify({
    codingScore: 70,
    communicationScore: 85,
    decision: "HIRE",
    summary: "Uses a map",
    codingFeedback: {},
    communicationFeedback: {},
  });
  const report = parseLocalReport(raw, false);
  assert.equal(report.communicationScore, null);
  assert.match(report.summary, /Local AI practice/);
  assert.equal(
    parseLocalReport("```json\n" + raw + "\n```", true).codingScore,
    70,
  );
});

test("local assessment provenance survives history normalization and report export", () => {
  const report = sanitizeReport(
    parseLocalReport(
      JSON.stringify({
        codingScore: 70,
        communicationScore: 80,
        decision: "HIRE",
        summary: "Explained the map lookup.",
        codingFeedback: {},
        communicationFeedback: {},
      }),
      true,
    ),
  );
  assert.equal(report.assessmentSource, "browser_local");
  const session = {
    report,
    problemTitle: "Pairs",
    language: "javascript",
    code: "return answer;",
    transcript: [],
    at: "2026-11-07",
  };
  assert.match(reportMarkup(session), /Browser local model/);
  assert.doesNotMatch(reportMarkup(session), /Legacy\/unversioned/);
  assert.match(
    reportMarkdown(session),
    /Assessment source: browser local model/,
  );
  assert.equal(
    sanitizeReport({ assessmentSource: "unknown", incomplete: true })
      .assessmentSource,
    undefined,
  );
});

test("local grading cannot penalize recognition conditions or personality", () => {
  for (const claim of [
    "A minor audio issue affected communication.",
    "The candidate seemed nervous.",
    "Good eye contact.",
  ]) {
    assert.throws(
      () =>
        parseLocalReport(
          JSON.stringify({
            codingScore: 70,
            communicationScore: 60,
            decision: "NO_HIRE",
            summary: claim,
          }),
          true,
        ),
      /engineering evidence only/,
    );
  }
});
