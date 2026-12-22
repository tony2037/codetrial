export const LOCAL_REPORT_PROMPT = `The interview is finished. Return ONLY one JSON object with these fields:
codingScore (integer 0-100), communicationScore (integer 0-100 or null when evidence is
insufficient), decision (HIRE or NO_HIRE), summary (at most 700 characters),
codingFeedback and communicationFeedback (each {strengths: string[], improvements: string[]}).
Use specific evidence from the supplied final code, actual tests, and candidate turns.
Test pass count alone does not establish code correctness. Do not infer unobserved behavior.
HIRE requires a working reasonably optimal solution AND clear engineering communication.
An empty or nonfunctional solution must have codingScore below 30.
Do not assess camera, accent, tone, speed, confidence, personality or appearance.
Do not invent transcript quotes, test outcomes or accomplishments.`;

export const LOCAL_REPORT_SCHEMA = {
  type: "object",
  properties: {
    codingScore: { type: "integer", minimum: 0, maximum: 100 },
    communicationScore: { type: ["integer", "null"], minimum: 0, maximum: 100 },
    decision: { type: "string", enum: ["HIRE", "NO_HIRE"] },
    summary: { type: "string" },
    ...Object.fromEntries(
      ["codingFeedback", "communicationFeedback"].map((key) => [
        key,
        {
          type: "object",
          properties: {
            strengths: { type: "array", items: { type: "string" } },
            improvements: { type: "array", items: { type: "string" } },
          },
          required: ["strengths", "improvements"],
          additionalProperties: false,
        },
      ]),
    ),
  },
  required: [
    "codingScore",
    "communicationScore",
    "decision",
    "summary",
    "codingFeedback",
    "communicationFeedback",
  ],
  additionalProperties: false,
};

export function parseLocalReport(text, hasCommunication) {
  const json = String(text)
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let report;
  try {
    report = JSON.parse(json);
  } catch {
    throw new Error(
      "The local model did not return a valid JSON report. Retry the report.",
    );
  }
  const score = (value) =>
    Number.isInteger(value) && value >= 0 && value <= 100;
  const feedback = (value) => ({
    strengths: Array.isArray(value?.strengths)
      ? value.strengths.filter((s) => typeof s === "string").slice(0, 8)
      : [],
    improvements: Array.isArray(value?.improvements)
      ? value.improvements.filter((s) => typeof s === "string").slice(0, 8)
      : [],
  });
  if (
    !score(report?.codingScore) ||
    !(report.communicationScore === null || score(report.communicationScore)) ||
    !["HIRE", "NO_HIRE"].includes(report.decision) ||
    typeof report.summary !== "string" ||
    !report.summary.trim()
  ) {
    throw new Error(
      "The local model did not return valid assessment fields. Retry the report.",
    );
  }
  const narrative = [
    report.summary,
    ...Object.values(feedback(report.codingFeedback)).flat(),
    ...Object.values(feedback(report.communicationFeedback)).flat(),
  ].join("\n");
  if (
    /\b(?:(?:audio|microphone|camera|transcription|speech recognition)\s+(?:issue|problem|quality|failure|error|gap)|(?:garbled|unclear|unintelligible)\s+(?:speech|audio|transcript)|accent|eye contact|body language|typing speed|nervousness|personality|voice tone|confident|nervous)\b/i.test(
      narrative,
    )
  ) {
    throw new Error(
      "The assessment must use engineering evidence only. Audio or recognition conditions, appearance, accent and personality must not affect scores or feedback. Treat missing or unclear speech as unavailable evidence, with no penalty.",
    );
  }
  return {
    assessmentSource: "browser_local",
    ...(!hasCommunication || report.communicationScore === null
      ? { incomplete: true }
      : {}),
    codingScore: report.codingScore,
    communicationScore: hasCommunication ? report.communicationScore : null,
    decision:
      hasCommunication && report.communicationScore !== null
        ? report.decision
        : null,
    summary: `Local AI practice feedback (not a verified hiring assessment). ${report.summary.slice(0, 900)}`,
    codingFeedback: feedback(report.codingFeedback),
    communicationFeedback: hasCommunication
      ? feedback(report.communicationFeedback)
      : { strengths: [], improvements: [] },
    hintsUsed: 0,
  };
}
