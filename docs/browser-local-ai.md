# Browser local AI interviews

Select **Browser local AI (no Google API key)** in the lobby to run the
interviewer's reasoning and report generation in the browser's `LanguageModel`
Prompt API. This works with a supported, enabled browser model; the model is
chosen by the browser, not by CodeTrial. Installing a translation extension
alone does not prove that the Prompt API model is ready.

## Start on Windows

From the repository root, run:

```powershell
.\scripts\start-local.ps1 -OpenBrowser
```

The launcher uses the official, SHA256-verified Windows server binary and serves
this checkout's `web/` files with `--web-dir`. No Rust build or Node.js runtime
is required to run the application. It keeps the config and database in
`%LOCALAPPDATA%\CodeTrial\BrowserLocalAI\data\` and uses a separate browser
profile in `%LOCALAPPDATA%\CodeTrial\BrowserLocalAI\EdgeProfile\`. These remain
outside the repository and OneDrive. `cargo clean` may remove the downloaded
server binary, but it does not remove your credentials, accounts or practice
history.

The first run opens Setup. Enter your LiveKit project's URL, API Key and API
Secret, and leave the Google key empty. Never commit credentials. The launcher
refuses a nonempty Google key in any of this installation's provider files:
the existing server token flow would otherwise also start a cloud interviewer.
Do not use this local browser option against a different server configured to
host cloud interviewers.

The launcher enables the Prompt API in its separate Edge profile. To use your
usual profile instead, enable **Prompt API for on-device language model** at
`edge://flags/#edge-llm-prompt-api-for-default`, restart Edge and visit
`http://127.0.0.1:3000/?interviewer=local`. Chrome requires its own built-in
Prompt API. Browser versions, model downloads and hardware determine whether
these experimental APIs are available.

## Hold an interview

If the lobby asks for a GitHub username, enter yours first. Without GitHub OAuth
configured, this is the repository's existing locally recorded handle flow; it
does not authenticate to GitHub. Local AI reports remain in device history.

1. Choose **Practice**, a problem, **Editor**, a language and a duration. Select
   **Browser local AI** as the interviewer.
2. In preflight, use **Check local model**. A first download can take several
   minutes. Complete the existing output and microphone checks; the camera can
   be skipped for an unrecorded practice interview. Starting also checks the
   model, before requesting a LiveKit room.
3. Jim's replies appear in the existing transcript and captions. Type your
   explanation or question in **Your answer or question**, then **Send to Jim**.
   Ask for hints in the same field. The latest code and actual test results are
   supplied with every request; running tests also requests feedback.
4. **Dictate locally** uses only on-device English speech recognition. When the
   browser's native local recognizer is unavailable, the bundled Whisper tiny
   English model runs locally in a worker. Pause to send, or press **Stop
   dictation**. Keep turns under 30 seconds. The first local model load can take
   several seconds. No Edge Dev installation or speech-service API key is
   required. If loading fails, type instead; no cloud recognizer is used.
5. **Read replies with a local voice** selects an installed local English voice.
   If none exists, the transcript remains available. **Stop Jim's voice** stops
   playback, and microphone mute stops dictation as well as the LiveKit track.
   The browser's speech output uses the system default output device.
6. Use **Interview step** to move through REACTO. This manually marks progress;
   it is not evidence that a step was answered correctly. A coding + behavioral
   loop also offers the STAR steps. Do not switch back to coding after entering
   the behavioral round.
7. **End interview** asks the local model to review the final evidence. Invalid
   or timed-out grading offers **Retry local report** and the existing incomplete
   summary/exit controls. A failed model call never invents a score.

Reports are labelled **Local AI practice feedback**, saved in this browser's
device history, and downloadable through the existing report UI. Local reports
are not uploaded to account history. Code retention follows the existing device
history limits. Conversation context is bounded to recent turns; the full final
code and latest test results are always supplied. If the model cannot handle
the solution's size, shorten it rather than treating a missing review as a pass.

## Scope

This is a practice backend. Strict Interview, visual whiteboard assessment,
server recording/replay and two-person peer interviews retain their existing
cloud path. The local model does not see camera frames or whiteboard images and
does not publish interviewer audio into the LiveKit room. Local screen recording
can still capture the tab's audible playback where the browser supports it.

Local reasoning avoids Gemini API requests, but the session still uses LiveKit
Cloud for media, and C/C++/Java tests still use Compiler Explorer. It is not a
fully offline application or a replacement for the cloud assessment contract.
The smaller browser model can make grading mistakes; its report is practice
feedback, not an independently verified hiring assessment.

## Implementation

The browser backend uses the existing ES module layout without a build step:

| Module | Responsibility |
| --- | --- |
| `web/local-interview-ui.js` | Adapt preflight, controls, transcript and report delivery to the interview page. |
| `web/local-interviewer.js` | Manage model contexts, serialize turns and cancel generation when the interview ends. |
| `web/local-report.js` | Own the local report prompt, output schema and validation. |
| `web/local-speech.js` | Select on-device recognition and installed local voices; cancel pending recognition on mute. |
| `web/offline-dictation.js` | Capture bounded microphone audio and discard cancelled worker responses. |
| `web/offline-speech-worker.js` | Load checksum-pinned Whisper assets and run recognition outside the UI thread. |

`web/interview.js` supplies current evidence and the existing lifecycle handlers.
Local reports use the existing sanitizer, renderer and device-history storage,
with `assessmentSource: "browser_local"` preserving their practice provenance.
`scripts/start-local.ps1` handles the Windows installation and isolated profile;
the normal vendor-fetch script also restores the nested speech model assets.

## Verification

```powershell
npm ci
npx playwright install chromium
node --test tests/browser/local-interviewer.test.js tests/browser/local-report.test.js tests/browser/local-speech.test.js tests/browser/local-interview-page.test.js
node --test tests/browser/offline-speech.test.js
```

The interview page tests use explicit model and room substitutes to exercise lifecycle,
actual JavaScript tests, report persistence and retry. They do not verify a real
LiveKit project, microphone or installed model. Test those separately in the
browser before claiming an installation is ready for voice interviews. The
offline speech test runs actual Whisper under a strict CSP, disables the
browser's network after loading, and recognizes the repository's test voice.

Browser API references: [Edge Prompt API](https://learn.microsoft.com/en-us/microsoft-edge/web-platform/prompt-api),
[Edge local speech recognition](https://learn.microsoft.com/en-us/microsoft-edge/web-platform/speech-recognition-api),
and [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api).
