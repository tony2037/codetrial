import { test } from "node:test";
import assert from "node:assert/strict";
import { createLocalSpeech } from "../../web/local-speech.js";

test("local speech refuses unavailable recognition without starting a cloud recognizer", async () => {
  let started = 0;
  class Recognition {
    static available = async () => "unavailable";
    start() {
      started++;
    }
  }
  const speech = createLocalSpeech({
    scope: { SpeechRecognition: Recognition },
  });
  await assert.rejects(speech.listen(), /not ready/);
  assert.equal(started, 0);
});

test("local dictation sends final speech and stops accepting it when muted", async () => {
  const received = [];
  let recognizer;
  class Recognition {
    static available = async () => "available";
    constructor() {
      recognizer = this;
    }
    start() {
      assert.equal(this.processLocally, true);
    }
    abort() {
      this.onend?.();
    }
  }
  const speech = createLocalSpeech({
    scope: { SpeechRecognition: Recognition },
    onText: (text) => received.push(text),
  });
  await speech.listen();
  const result = Object.assign([{ transcript: "I use a map" }], {
    isFinal: true,
  });
  recognizer.onresult({ resultIndex: 0, results: [result] });
  recognizer.onend();
  assert.deepEqual(received, ["I use a map"]);
  await speech.listen();
  const old = recognizer;
  speech.setEnabled(false);
  old.onresult({ resultIndex: 0, results: [result] });
  assert.deepEqual(received, ["I use a map"]);
  speech.dispose();
});

test("speech synthesis selects only an installed local English voice", () => {
  const spoken = [];
  const local = { name: "Local English", lang: "en-US", localService: true };
  const speech = createLocalSpeech({
    scope: {
      speechSynthesis: {
        cancel() {},
        getVoices: () => [
          { name: "Cloud English", lang: "en-US", localService: false },
          local,
        ],
        speak: (utterance) => spoken.push(utterance),
      },
      SpeechSynthesisUtterance: class {
        constructor(text) {
          this.text = text;
        }
      },
    },
  });
  speech.speak("Explain the edge case.");
  assert.equal(spoken[0].voice, local);
});

test("muting while native speech availability is pending cancels microphone access", async () => {
  let available;
  let created = 0;
  class Recognition {
    static available = () =>
      new Promise((resolve) => {
        available = resolve;
      });
    constructor() {
      created++;
    }
  }
  const speech = createLocalSpeech({
    scope: { SpeechRecognition: Recognition },
  });
  const pending = speech.listen();
  speech.setEnabled(false);
  available("available");
  await pending;
  await speech.listen();
  assert.equal(created, 0);
  speech.dispose();
});

test("repeated dictation clicks share a pending native speech check", async () => {
  let available;
  let created = 0;
  class Recognition {
    static available = () =>
      new Promise((resolve) => {
        available = resolve;
      });
    constructor() {
      created++;
    }
    start() {}
    abort() {}
  }
  const speech = createLocalSpeech({
    scope: { SpeechRecognition: Recognition },
  });
  const pending = speech.listen();
  await speech.listen();
  available("available");
  await pending;
  assert.equal(created, 1);
  speech.dispose();
});
