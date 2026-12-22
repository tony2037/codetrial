# Offline speech runtime

Transformers.js 3.8.1 (Apache-2.0) and its bundled ONNX Runtime Web
1.22.0-dev.20250409-89f8206ba4 (MIT), from
<https://github.com/huggingface/transformers.js> and
<https://github.com/microsoft/onnxruntime>.

The browser bundle and WASM glue are fetched, not committed. Their exact bytes
are pinned in `SHA256SUMS` and restored by `scripts/fetch-vendor.sh`.
CodeTrial disables remote model loading and serves the pinned English speech
model from its own origin. Inference runs in a worker using the WASM CPU
backend with one thread, so it needs neither cross-origin isolation nor a
cloud speech service. This preserves the existing CSP without `unsafe-eval`.
