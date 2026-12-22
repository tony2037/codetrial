import { env, pipeline } from "./vendor/transformers/transformers.min.js";

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "/vendor/";
env.backends.onnx.wasm.wasmPaths = "/vendor/transformers/";
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;
let model = null;
let queue = Promise.resolve();

async function load() {
  if (!model) {
    model = pipeline("automatic-speech-recognition", "whisper-tiny.en", {
      device: "wasm",
      dtype: "q8",
      local_files_only: true,
      progress_callback: (progress) => {
        if (progress.status === "progress")
          self.postMessage({
            type: "status",
            text: `Loading offline speech: ${Math.round(progress.progress)}%`,
          });
      },
    }).catch((error) => {
      model = null;
      throw error;
    });
  }
  return model;
}

self.onmessage = ({ data }) => {
  queue = queue
    .catch(() => {})
    .then(async () => {
      try {
        const recognizer = await load();
        if (data.type === "load") self.postMessage({ type: "ready" });
        else if (data.type === "transcribe") {
          const result = await recognizer(data.audio, {
            chunk_length_s: 30,
            stride_length_s: 5,
            max_new_tokens: 160,
            do_sample: false,
          });
          self.postMessage({
            type: "result",
            id: data.id,
            text: result.text.trim(),
          });
        }
      } catch (error) {
        self.postMessage({
          type: "error",
          id: data.id,
          message: `Offline speech: ${error.message}`,
        });
      }
    });
};
