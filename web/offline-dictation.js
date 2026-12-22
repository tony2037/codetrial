export function createOfflineDictation({
  scope = globalThis,
  stream = () => null,
  onText = () => {},
  onStatus = () => {},
  onListening = () => {},
}) {
  let worker = null;
  let loading = null;
  let ready = false;
  let disposed = false;
  let starting = false;
  let recording = false;
  let generation = 0;
  let context = null;
  let source = null;
  let processor = null;
  let chunks = [];
  let count = 0;
  let startedAt = 0;
  let lastVoice = 0;
  let resolveLoad;
  let rejectLoad;
  let loadTimer;

  function releaseAudio() {
    recording = false;
    if (processor) processor.onaudioprocess = null;
    source?.disconnect();
    processor?.disconnect();
    source = processor = null;
    void context?.close().catch(() => {});
    context = null;
    onListening(false);
  }

  function prepare() {
    if (disposed) return Promise.reject(new Error("Offline speech has ended."));
    if (ready) return Promise.resolve();
    if (loading) return loading;
    if (!scope.Worker)
      return Promise.reject(
        new Error(
          "Offline speech needs Web Workers. Type your answer instead.",
        ),
      );
    onStatus("Loading the offline English speech model...");
    worker = new scope.Worker("/offline-speech-worker.js", { type: "module" });
    loading = new Promise((resolve, reject) => {
      resolveLoad = resolve;
      rejectLoad = reject;
      loadTimer = scope.setTimeout(
        () =>
          reject(
            new Error(
              "Offline speech model loading timed out. Reload and retry.",
            ),
          ),
        120_000,
      );
    });
    worker.onmessage = ({ data }) => {
      if (disposed) return;
      if (data.type === "ready") {
        ready = true;
        scope.clearTimeout(loadTimer);
        resolveLoad();
      } else if (data.type === "status") onStatus(data.text);
      else if (data.type === "error") {
        scope.clearTimeout(loadTimer);
        if (!ready) rejectLoad(new Error(data.message));
        else if (data.id === generation) onStatus(data.message);
      } else if (data.type === "result" && data.id === generation) {
        if (data.text.trim()) onText(data.text.trim());
        else onStatus("No speech recognized. Try again or type your answer.");
      }
    };
    worker.onerror = () => {
      scope.clearTimeout(loadTimer);
      const error = new Error(
        "The offline speech worker could not load. Check the local speech assets and reload.",
      );
      rejectLoad(error);
      onStatus(error.message);
    };
    worker.postMessage({ type: "load" });
    return loading;
  }

  function finish() {
    if (!recording) return;
    releaseAudio();
    if (!lastVoice || count < 4000) {
      chunks = [];
      count = 0;
      onStatus("No speech captured. Try again or type your answer.");
      return;
    }
    const audio = new Float32Array(count);
    let offset = 0;
    for (const chunk of chunks) {
      audio.set(chunk, offset);
      offset += chunk.length;
    }
    chunks = [];
    count = 0;
    onStatus("Transcribing on this device...");
    worker.postMessage({ type: "transcribe", id: generation, audio }, [
      audio.buffer,
    ]);
  }

  return {
    prepare,
    async listen() {
      if (recording) {
        finish();
        return;
      }
      if (starting || disposed) return;
      starting = true;
      const request = ++generation;
      try {
        await prepare();
        if (disposed || request !== generation) return;
        const input = stream();
        if (
          !input
            ?.getAudioTracks()
            .some((track) => track.readyState === "live" && track.enabled)
        ) {
          throw new Error("Turn on the interview microphone before dictating.");
        }
        context = new scope.AudioContext({ sampleRate: 16000 });
        await context.resume();
        if (disposed || request !== generation) {
          releaseAudio();
          return;
        }
        source = context.createMediaStreamSource(input);
        processor = context.createScriptProcessor(4096, 1, 1);
        chunks = [];
        count = 0;
        lastVoice = 0;
        startedAt = Date.now();
        recording = true;
        processor.onaudioprocess = ({ inputBuffer }) => {
          if (!recording || disposed) return;
          const samples = new Float32Array(inputBuffer.getChannelData(0));
          chunks.push(samples);
          count += samples.length;
          let energy = 0;
          for (const value of samples) energy += value * value;
          const now = Date.now();
          if (Math.sqrt(energy / samples.length) > 0.012) lastVoice = now;
          if ((lastVoice && now - lastVoice > 1400) || now - startedAt > 30_000)
            finish();
        };
        source.connect(processor);
        processor.connect(context.destination);
        onListening(true);
        onStatus(
          "Listening on this device. Pause or press Stop dictation to send (up to 30 seconds).",
        );
      } catch (error) {
        releaseAudio();
        throw error;
      } finally {
        starting = false;
      }
    },
    stop() {
      generation++;
      releaseAudio();
      chunks = [];
      count = 0;
    },
    dispose() {
      disposed = true;
      this.stop();
      scope.clearTimeout(loadTimer);
      rejectLoad?.(new Error("Offline speech has ended."));
      worker?.terminate();
      worker = null;
    },
  };
}
