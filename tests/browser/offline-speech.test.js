import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { launchChromium, root, startStaticServer } from "./source.js";
import { createOfflineDictation } from "../../web/offline-dictation.js";

test("offline dictation ignores a cancelled transcription and terminates its worker", async () => {
  let worker;
  let terminated = 0;
  const messages = [];
  const speech = createOfflineDictation({
    scope: {
      Worker: class {
        constructor() {
          worker = this;
        }
        postMessage() {
          queueMicrotask(() => this.onmessage({ data: { type: "ready" } }));
        }
        terminate() {
          terminated++;
        }
      },
      setTimeout,
      clearTimeout,
    },
    onText: (text) => messages.push(text),
  });
  await speech.prepare();
  speech.stop();
  worker.onmessage({
    data: { type: "result", id: 0, text: "cancelled answer" },
  });
  assert.deepEqual(messages, []);
  speech.dispose();
  assert.equal(terminated, 1);
});

test(
  "Whisper recognizes the real test voice with networking disabled and production-style CSP",
  { timeout: 120_000 },
  async (t) => {
    if (
      !existsSync(
        join(
          root,
          "web/vendor/whisper-tiny.en/onnx/encoder_model_quantized.onnx",
        ),
      )
    ) {
      t.skip("offline speech assets unavailable; run scripts/fetch-vendor.sh");
      return;
    }
    const browser = await launchChromium();
    if (!browser) {
      t.skip("playwright chromium unavailable");
      return;
    }
    t.after(() => browser.close());
    const { server, base } = await startStaticServer({
      handle: (_request, response, url) => {
        response.setHeader(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self' blob: 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob:",
        );
        if (url.pathname !== "/speech-test") return false;
        response.setHeader("content-type", "text/html");
        response.end(
          "<!doctype html><title>Offline speech verification</title>",
        );
        return true;
      },
    });
    t.after(() => new Promise((done) => server.close(done)));
    const context = await browser.newContext();
    const page = await context.newPage();
    const requests = [];
    page.on("request", (request) =>
      requests.push(new URL(request.url()).origin),
    );
    await page.goto(`${base}/speech-test`);
    await page.evaluate(async () => {
      const audio = new AudioContext({ sampleRate: 16000 });
      const buffer = await audio.decodeAudioData(
        await (await fetch("/audio/test-voice.wav")).arrayBuffer(),
      );
      window.speechSamples = new Float32Array(buffer.getChannelData(0));
      await audio.close();
      window.offlineWorker = new Worker("/offline-speech-worker.js", {
        type: "module",
      });
      window.offlineWorker.onmessage = ({ data }) => {
        if (data.type === "ready") window.offlineReady = true;
        if (data.type === "result") window.offlineTranscript = data.text;
        if (data.type === "error") window.offlineError = data.message;
      };
      window.offlineWorker.onerror = (error) => {
        window.offlineError = error.message;
      };
      window.offlineWorker.postMessage({ type: "load" });
    });
    await page.waitForFunction(
      () => window.offlineReady || window.offlineError,
      null,
      { timeout: 60_000 },
    );
    assert.equal(await page.evaluate(() => window.offlineError), undefined);
    assert.ok(
      requests.every((origin) => origin === base),
      "speech must not fetch a cloud model or speech service",
    );
    await context.setOffline(true);
    await page.evaluate(() =>
      window.offlineWorker.postMessage(
        { type: "transcribe", id: 1, audio: window.speechSamples },
        [window.speechSamples.buffer],
      ),
    );
    await page.waitForFunction(
      () => window.offlineTranscript !== undefined || window.offlineError,
      null,
      { timeout: 60_000 },
    );
    assert.equal(await page.evaluate(() => window.offlineError), undefined);
    assert.match(
      await page.evaluate(() => window.offlineTranscript),
      /your audio is working/i,
    );
    await page.evaluate(() => window.offlineWorker.terminate());
    await context.close();
  },
);
