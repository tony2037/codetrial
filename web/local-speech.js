import { createOfflineDictation } from "./offline-dictation.js";

export function createLocalSpeech({
  scope = globalThis,
  stream = () => null,
  volume = () => 1,
  onText = () => {},
  onStatus = () => {},
  onListening = () => {},
}) {
  const Recognition = scope.SpeechRecognition || scope.webkitSpeechRecognition;
  scope.speechSynthesis?.getVoices();
  let recognition = null;
  let disposed = false;
  let listening = false;
  let starting = false;
  let generation = 0;
  let enabled = true;
  let offline = null;
  const offlineSpeech = () =>
    (offline ||= createOfflineDictation({
      scope,
      stream,
      onText,
      onStatus,
      onListening,
    }));

  function stop() {
    generation++;
    offline?.stop();
    const previous = recognition;
    recognition = null;
    previous?.abort();
    listening = false;
    onListening(false);
    scope.speechSynthesis?.cancel();
  }

  async function startRecognition(request) {
    if (listening) {
      recognition?.stop();
      return;
    }
    if (!Recognition?.available && scope.Worker) {
      scope.speechSynthesis?.cancel();
      return offlineSpeech().listen();
    }
    if (!Recognition?.available)
      throw new Error(
        "On-device speech recognition is unavailable. Type your answer below; no cloud speech service will be used.",
      );
    const options = { langs: ["en-US"], processLocally: true };
    let available = await Recognition.available(options);
    if (disposed || !enabled || request !== generation) return;
    if (
      ["downloadable", "downloading"].includes(available) &&
      Recognition.install
    ) {
      onStatus("Downloading the local English speech pack...");
      if (!(await Recognition.install(options)))
        throw new Error(
          "The local speech pack could not be installed. Type your answer below.",
        );
      available = await Recognition.available(options);
    }
    if (disposed || !enabled || request !== generation) return;
    if (available !== "available" && scope.Worker) {
      scope.speechSynthesis?.cancel();
      return offlineSpeech().listen();
    }
    if (available !== "available")
      throw new Error(
        "Local English speech recognition is not ready. Type your answer below.",
      );
    stop();
    recognition = new Recognition();
    recognition.lang = "en-US";
    recognition.processLocally = true;
    recognition.continuous = false;
    recognition.interimResults = false;
    const active = recognition;
    let text = "";
    active.onresult = (event) => {
      if (disposed || recognition !== active || !enabled) return;
      for (
        let index = event.resultIndex;
        index < event.results.length;
        index++
      ) {
        if (event.results[index].isFinal)
          text += event.results[index][0].transcript + " ";
      }
    };
    active.onerror = (event) => {
      if (!disposed && recognition === active && event.error !== "aborted")
        onStatus(`Local speech: ${event.error}. You can type your answer.`);
    };
    active.onend = () => {
      if (recognition !== active) return;
      recognition = null;
      listening = false;
      onListening(false);
      if (!disposed && enabled && text.trim()) onText(text.trim());
    };
    active.start();
    listening = true;
    onListening(true);
    onStatus("Listening locally. Pause or press Stop dictation to send.");
  }

  async function listen() {
    if (disposed || !enabled || starting) return;
    starting = true;
    const request = generation;
    try {
      return await startRecognition(request);
    } finally {
      starting = false;
    }
  }

  return {
    listen,
    stop,
    speak(text) {
      if (disposed || listening) return;
      const voice = scope.speechSynthesis
        ?.getVoices()
        .find((item) => item.localService && /^en\b/i.test(item.lang));
      if (!voice || !scope.SpeechSynthesisUtterance) {
        onStatus(
          "Local AI ready. No local English voice is installed; read Jim's reply in the transcript.",
        );
        return;
      }
      scope.speechSynthesis.cancel();
      const utterance = new scope.SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.volume = Math.max(0, Math.min(1, Number(volume()) || 0));
      scope.speechSynthesis.speak(utterance);
    },
    setEnabled(value) {
      enabled = value;
      if (!value) stop();
    },
    dispose() {
      disposed = true;
      stop();
      offline?.dispose();
    },
  };
}
