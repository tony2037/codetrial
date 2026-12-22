import { createLocalInterviewer } from "./local-interviewer.js";
import { createLocalSpeech } from "./local-speech.js";
import { FRAMEWORKS } from "./lib.js";

export function mountLocalInterview(host) {
  const { state, nodes, params } = host;
  if (params.get("interviewer") !== "local") return null;
  nodes.interviewerVoice.disabled = true;
  nodes.interviewerAccent.disabled = true;
  const panel = document.createElement("section");
  panel.id = "local-ai-panel";
  panel.className = "local-interview-panel";
  panel.setAttribute("aria-label", "Browser local AI interviewer");
  panel.innerHTML = `
    <strong>Browser local AI</strong>
    <p class="muted small">Interview reasoning stays on this device. LiveKit still carries the microphone and camera. Use Practice + Editor for local AI. Cloud recording and Strict Interview require the cloud interviewer.</p>
    <p data-local-ai-status role="status">Check the local model before starting.</p>
    <button type="button" data-local-ai-check>Check local model</button>
    <div data-local-ai-controls hidden>
      <form>
        <label>Your answer or question<textarea data-local-ai-input rows="3" maxlength="4000" placeholder="Explain your approach, ask for a hint, or discuss a test result."></textarea></label>
        <button type="submit">Send to Jim</button>
        <button type="button" data-local-dictate>Dictate locally</button>
        <button type="button" data-local-stop-voice>Stop Jim's voice</button>
        <label><input type="checkbox" data-local-read-aloud checked> Read replies with a local voice</label>
      </form>
      <label>Interview step (manual progress)<select data-local-phase></select></label>
    </div>`;
  const message = panel.querySelector("[data-local-ai-status]");
  const controls = panel.querySelector("[data-local-ai-controls]");
  const input = panel.querySelector("textarea");
  const form = panel.querySelector("form");
  const check = panel.querySelector("[data-local-ai-check]");
  const dictate = panel.querySelector("[data-local-dictate]");
  const phase = panel.querySelector("[data-local-phase]");
  const readAloud = panel.querySelector("[data-local-read-aloud]");
  for (const button of panel.querySelectorAll("button"))
    button.classList.add("pill-button");
  const tabs = nodes.problemTab.parentElement;
  const localTab = document.createElement("button");
  localTab.type = "button";
  localTab.className = "tab-button";
  localTab.textContent = "Local AI";
  localTab.setAttribute("aria-controls", panel.id);
  tabs.addEventListener("click", (event) => {
    const target = event.target.closest("button");
    if (target === localTab) {
      panel.hidden = false;
      nodes.problemPanel.hidden = true;
      nodes.transcriptPanel.hidden = true;
      nodes.problemTab.classList.remove("selected");
      nodes.transcriptTab.classList.remove("selected");
      localTab.classList.add("selected");
      localTab.setAttribute("aria-pressed", "true");
    } else if (target === nodes.problemTab || target === nodes.transcriptTab) {
      panel.hidden = true;
      localTab.classList.remove("selected");
      localTab.setAttribute("aria-pressed", "false");
    }
  });
  let active = false;
  let disposed = false;
  let busy = false;
  let paused = false;
  let endReason = "candidate_ended";
  const completed = new Set();
  const phases = [
    ...FRAMEWORKS.coding.steps,
    ...(host.interviewLoop === "coding_only"
      ? []
      : FRAMEWORKS.behavioral.steps),
  ];
  for (const step of phases) {
    const option = document.createElement("option");
    option.value = step.id;
    option.textContent = step.label;
    phase.append(option);
  }
  const setStatus = (text) => {
    if (disposed) return;
    message.textContent = text;
    host.label(
      text === "Local AI thinking..." ? "Thinking locally..." : "Local AI",
    );
  };
  const speech = createLocalSpeech({
    stream: () => state.localUserStream,
    volume: () =>
      nodes.jimMute.getAttribute("aria-pressed") === "true"
        ? 0
        : Number(nodes.jimVolumeRange.value) / 100,
    onText: (text) => {
      if (!active || paused || !state.micEnabled) return;
      input.value = text;
      form.requestSubmit();
    },
    onStatus: setStatus,
    onListening: (value) => {
      dictate.textContent = value ? "Stop dictation" : "Dictate locally";
    },
  });
  nodes.jimMute.addEventListener("click", () =>
    queueMicrotask(() => {
      if (nodes.jimMute.getAttribute("aria-pressed") === "true") speech.stop();
    }),
  );
  const agent = createLocalInterviewer({
    snapshot: () => ({ ...host.snapshot(), phase: phase.value }),
    transcript: host.transcript,
    status: setStatus,
    output: (text) => {
      if (readAloud.checked && active) speech.speak(text);
    },
  });
  async function act(action) {
    if (busy || disposed || !active) return;
    busy = true;
    input.disabled = true;
    for (const button of controls.querySelectorAll(
      'button[type="submit"], [data-local-dictate]',
    ))
      button.disabled = true;
    try {
      await action();
    } catch (error) {
      if (!disposed) setStatus(error.message);
    } finally {
      busy = false;
      input.disabled = false;
      for (const button of controls.querySelectorAll(
        'button[type="submit"], [data-local-dictate]',
      ))
        button.disabled = !active;
    }
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || busy || !active) return;
    speech.stop();
    if (paused) {
      paused = false;
      host.control({ type: "thinking_state", thinking: false });
    }
    input.value = "";
    void act(() => agent.reply(text));
  });
  dictate.addEventListener("click", () => {
    if (!state.micEnabled) {
      setStatus("Turn your microphone on before dictating.");
      return;
    }
    void speech.listen().catch((error) => setStatus(error.message));
  });
  panel
    .querySelector("[data-local-stop-voice]")
    .addEventListener("click", speech.stop);
  readAloud.addEventListener("change", () => {
    if (!readAloud.checked) speech.stop();
  });
  phase.addEventListener("change", () => {
    if (busy || !active) return;
    for (const step of phases) {
      if (step.id === phase.value) break;
      completed.add(step.id);
    }
    host.control({ type: "framework_state", phases: [...completed] });
    if (FRAMEWORKS.behavioral.steps.some((step) => step.id === phase.value))
      host.control({
        type: "round_state",
        round: "behavioral",
        status: "started",
      });
    void act(() =>
      agent.request(
        `Guide the ${phase.selectedOptions[0].textContent} step. Ask one question grounded in the current evidence. Do not treat choosing a step as proof of completing it.`,
      ),
    );
  });
  const prepare = async () => {
    if (host.strict || host.whiteboard || host.recordingEnabled)
      throw new Error(
        "Browser local AI supports Practice with Editor. Choose the cloud interviewer for Strict Interview, visual whiteboard assessment or server recording.",
      );
    const response = await fetch("/api/session", {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok)
      throw new Error(
        "Could not check this server's interviewer configuration. Retry before starting.",
      );
    const server = await response.json();
    if (typeof server.candidateVideo === "boolean")
      throw new Error(
        "This server also hosts a Gemini interviewer. Run scripts/start-local.ps1 with the Google key empty before using browser local AI.",
      );
    await agent.prepare();
    setStatus(
      "Local model ready. Complete the microphone and output checks, then start.",
    );
  };
  check.addEventListener("click", async () => {
    check.disabled = true;
    try {
      await prepare();
    } catch (error) {
      setStatus(error.message);
    } finally {
      check.disabled = false;
    }
  });
  nodes.audioStatus.before(panel);
  return {
    prepare,
    start() {
      active = true;
      nodes.transcriptPanel.before(panel);
      panel.classList.add("side-panel");
      panel.querySelector("p").hidden = true;
      tabs.append(localTab);
      controls.hidden = false;
      check.hidden = true;
      state.interviewerPresent = true;
      localTab.click();
      localTab.focus();
      return act(() => agent.start());
    },
    publish(topic, payload) {
      if (!active || state.phase !== "live") return;
      if (topic === "control" && payload.type === "thinking") {
        paused = payload.thinking;
        host.control({ type: "thinking_state", thinking: paused });
        if (paused) speech.stop();
      } else if (topic === "control" && payload.type === "yield_turn") {
        paused = false;
        host.control({ type: "thinking_state", thinking: false });
        return act(() =>
          agent.request(
            "The candidate has yielded the turn. Ask a follow-up about the latest solution and test evidence.",
          ),
        );
      } else if (topic === "test_results" && !paused) {
        return act(() =>
          agent.request(
            "Discuss the actual latest test results, without assuming that passing tests proves correctness.",
          ),
        );
      }
    },
    micChanged() {
      speech.setEnabled(state.micEnabled);
    },
    async finish(reason) {
      if (reason) endReason = reason;
      active = false;
      speech.stop();
      controls.hidden = true;
      nodes.endingDetail.textContent =
        "The browser model is reviewing your final code and interview evidence...";
      try {
        const report = await agent.finish();
        if (disposed || !report || state.phase !== "ending") return;
        await host.report({
          ...report,
          interviewLoop: host.interviewLoop,
          endReason,
        });
      } catch (error) {
        if (disposed || state.phase !== "ending") return;
        nodes.endingDetail.textContent = error.message;
        nodes.forceReport.hidden = false;
        nodes.leaveRoom.hidden = false;
        nodes.retryReport.hidden = false;
        nodes.retryReport.disabled = false;
        nodes.retryReport.textContent = "Retry local report";
        nodes.retryReport.onclick = () => {
          nodes.retryReport.hidden = true;
          void this.finish();
        };
      }
    },
    dispose() {
      disposed = true;
      active = false;
      speech.dispose();
      agent.dispose();
    },
  };
}
