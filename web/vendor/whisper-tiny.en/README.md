# Whisper tiny English model

Quantized ONNX conversion of Whisper tiny.en, pinned to
`Xenova/whisper-tiny.en` revision
`79fb389fc764e7c395bd330e9531d9d32ada7049` on Hugging Face.
The underlying Whisper model is from <https://github.com/openai/whisper>.
The conversion is Apache-2.0; the base Whisper model is MIT. The Apache license
is in `../LICENSE-apache-2.0.txt`; the Whisper license is included here.

The model, tokenizer and configuration bytes are fetched, not committed.
Each directory's `FETCH` pins the source revision and `SHA256SUMS` pins every
download. Runtime requests use CodeTrial's own origin with remote loading
disabled. Audio samples and transcripts are never sent to Hugging Face or
another speech service.
