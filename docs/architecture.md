# Architecture

## Voice target eligibility in 1.1.2

Hands-free activation survives physical key release. The key watcher still checks for interference, while the next deliberate shortcut stops the session. Fast bypasses writing only with Keep original. An explicit language uses a single writing pass, with style applied in that same request if enabled. OpenRouter voice uses a non-streaming completion and validates the terminal choice before script and content checks. The selection popup retains streaming. The session pins the writing route and refuses a changed route. Same-language Smart allows the initial complete transcript to take the existing delivery path when formatting fails. Explicit transformations, recovered results and uncertain writes stay in review. Current output preferences and insertion consent must still agree at delivery. The native editor session checks selection and spacing at the original caret. For verified notepad.exe / RichEditD2DPT only, the owner approved a narrow extension to the classic Edit route. A single line of printable ASCII with tested typographic punctuation at a collapsed caret uses one guarded EM_REPLACESEL. Other runs retain protected paste because mixed scripts can split Undo. No retry follows an uncertain write. The helper checks the resulting text, caret and target identity before success. Review edits are temporary renderer state and never cross the privileged insertion boundary.

For verified UI Automation editors, `KeyboardInput.TypeSteps` sends tagged Unicode input in steps of at most 16 UTF-16 units. `VoiceEditorSession` checks the session, foreground window, native focus and field identity before each step. The first failed check ends the write with `input-interrupted`. Chromium assigns the caret to a text run inside the field. `UiaVoiceEditor` accepts that run only through a passive path to the exact editor and an owned caret range. `EditorSnapshot` marks generated placeholder text and empty paragraphs before the write, so readback can require the exact resulting text. Readback may wait up to six seconds while the text is still arriving. It never sends input again. `WebViewIsland` finds the focused field of WinUI 3 apps that host WebView2, such as WhatsApp Desktop, only below the app's own focus window. For Word, `VoiceEditorSession.EditAndVerify` makes one `Range.InsertAfter` for plain single-line text. A one-shot claim prevents a timed-out worker from writing later.

The helper checks the foreground window, application policy and focused control before requesting media. A missing UI Automation anchor or an in-host placeholder gets one bounded re-read of the same focused element. The second lookup must prove full ownership. A recovered anchor or eligible text surface with unknown writeability permits review only. A refused app gets its own reason from `VoiceHold.PolicyReason`: turned off by a rule, protected, elevated or TypeEase's own window. An uncertain password status still blocks recording. Since Stage 15K.2G an ordinary, non-password element that is read-only, unverified or owned by an unproven process permits recording for review only (`VoiceHold.CanReview`). That session drops its field and adapter, so nothing can be inserted. A field that is still appearing is asked for again for up to 500 ms (`VoiceHold.Unsettled`). For insertion, both startup samples must agree on focus, runtime identity and control type. Either review-only result excludes insertion, even if a later sample looks writable.

The voice overlay uses one BrowserWindow and one React root per document. Re-evaluating the renderer entry keeps its current recorder and IPC subscription. A dismissed terminal error cannot be recreated by a late visible cancellation for that inactive session.

## Release dependencies

The packaged updater uses semver 7.8.6. The Windows build uses scoped minimatch 11.0.11 overrides. Production updates remain disabled. See [the release notes](RELEASE-NOTES-v1.1.1.md).

## Connection availability

The desktop main process requires a development build, a non-mock session, an unpackaged app and an explicit sign-in flag for ChatGPT. Packaged builds keep this path disabled even when the flag is set. API-key providers use separate settings and billing.

## v1.1.1 recording startup

After authorization the extended recorder resumes the silent worklet with no input connected. It attaches the live source only after two consecutive 128-frame advances. The first input block anchors capture. The worklet holds eight consecutive blocks before reporting readiness and draining those blocks. A clock jump during settling restarts that sequence within a bounded startup window. The setup watchdog, track checks, cancellation and session ownership apply throughout. At 16 kHz, each 128-frame step represents 8 ms. A forward gap after readiness terminates recording. The processor reports only a bounded operation, counters and numeric stack positions. The renderer stops tracks and closes the port and context. It cannot restore interrupted PCM that was never finalized. A retained transcript from completed provider work has a separate expiry and retry policy.


The voice AudioWorklet checks absolute sample position. One repeated timestamp between two 128-frame callbacks is provisional until the next clock matches the total frames received. Stop or the duration cap during that interval discards unconfirmed data and reports discontinuity. The PCM sink, foreground and upload checks remain strict. [Clock evidence and unresolved startup failure](future/RECORDING-INTERRUPTION-ROOT-CAUSE.md).

The writing popup can reuse one capture session for several actions. After Copy, the dismissal timer checks the session, the copied state and whether instructions are being edited. A new generation clears copied state so an earlier timer cannot close that request. See [Stage 15J.1](stages/STAGE-15J.1.md).

The Stage 15A audit found two independent Voice Typing clocks in v1.1.0. Native validation starts before microphone preparation. The renderer starts its recording limit later. Hands-free processing can still hit the native 120-second deadline after Stop.

[Stage 15B](stages/STAGE-15B.md) separates those clocks on development/v1.1.1. Main owns the session UUID and generation. The renderer closes tracks at Stop or the two-minute limit before dispatch. A scoped voice.gesture finish request ends native capture authority for Hands-free or limit stops. Push-to-Talk release sets the same stop timestamp. The helper keeps foreground and safety vetoes active for up to 135 seconds from Stop. Automatic paste still requires physical release and fresh target validation within 240 seconds of creation. Main accepts one clip and aborts processing on cancellation. Limit endings and Hands-free go to review.

The [Codex Evidence Pack](codex-evidence/README.md) connects these design decisions to the development record, tests and Windows release verification.

The [release verification record](codex-evidence/RELEASE-VERIFICATION.md) relates the published runtime source and the Windows x64 prerelease to the original installer build.

## Capture selected text shortcut

The Shortcuts screen records a Windows accelerator and validates it against the supported keys and Push-to-Talk. Main requests registration through the native helper before saving. The helper keeps the previous registration if Windows rejects the replacement. A successful combination is stored with the selection settings and registered when the helper starts. Push-to-Talk retains its own held-key lifecycle and rejects overlapping combinations.

## Stage 13B.14 recording eligibility

When automatic insertion is off, a safe UI Automation editor proceeds to the second identity and eligibility check without an insertion snapshot. A Word target that needs independent evidence still goes through the NativeOM check in metadata-only mode. The native insertion gate requires separate authorization.

## Stage 13B.12 focused editor verification

The native helper separates blocked targets, verified writable targets with Copy, and targets with an exact insertion adapter. A single fresh UI Automation focus query can recover a windowless editor beneath the original Pane if native and foreground focus stay stable and the recovered editor passes the same identity, ownership, password and writability checks. The helper rechecks editor identity before it arms recording.

## Stage 13B.11 Voice Typing overlay

The held capture overlay uses a nonactivating BrowserWindow in the target display’s work area. Preparing requires a verified native target. Its isolated renderer can request audio only while visible and armed, and Listening follows recorder readiness. Generation checks protect microphone, audio handoff and terminal dismissal across cancellations. Review and error expand on the same display. Release feedback is optional, and failures there leave audio delivery intact. The native ownership checks and verified-editor insertion rules remain in force. [Editor compatibility and physical acceptance](compatibility-matrix.md).

## Historical Stage 13B.8 release-candidate verification

On a fresh launch of the Stage 13B.7 unpacked app, the owner held the shortcut once in the empty Teams self-chat composer. Listening did not appear. The exact failing step for that hold is unknown. Physical Word insertion and installed-app acceptance are also open. The current build passed 960 application tests and 316 native tests. Production updates are disabled. [Stage 13B.8 results and owner checklist](stages/STAGE-13B.8.md).

## Stage 13B.4 voice editor adapters

`VoiceHold` keeps native Edit/Notepad first, then uses a bounded `VoiceEditorSession`. `UiaVoiceEditor` verifies the exact focused element, runtime identity, owned native/hosted windows, writable collapsed range and editor-contained DocumentRange. Its enclosing element must be the editor or a descendant connected by at most four same-process, enabled, non-password parents with runtime identities. Only the reported owner-to-editor parent path is followed; a parent page, sibling, cycle or unknown node is rejected. The selection owner must be exactly the editor and the collapsed range must be inside the document. Foreground/native focus, host ownership and focused runtime identity are checked before and after this proof. It runs before text reads and is repeated after the bounded snapshot. TextPattern2 caret evidence is checked when present; otherwise the degenerate TextPattern selection is the caret. `WordVoiceEditor` resolves only the focused `_WwG` through OBJID_NATIVEOM, verifies active window/document/pane, protection and selection, and restricts insertion to a simple main-story range. Positive writability without exact insertion evidence permits Copy-only recording.

Workers use MTA for UIA and STA for Word, with caller deadlines and one process-wide worker limit. They only read; late timed-out calls cannot inject input. Prefix/suffix snapshots and range/COM identities live only for the session. Clipboard sequence is rechecked after slow validation. New adapters issue one guarded Ctrl+V and verify the resulting prefix/transcript/suffix; they never replace whole content, send Enter, retry an uncertain paste or perform automatic Undo. The final focus-check/SendInput interval is not atomic. Native Edit/Notepad still use addressed WM_PASTE.

Schema 3 diagnostics retain bounded ancestor metadata, native focus class/ownership, collapsed selection, editor-owned document range and a metadata-only Word NativeOM probe. An owned, enabled, non-password Chrome Document reported as read-only, or a Chrome Pane lacking focus or text support, triggers three fresh UIA observations, with two 500 ms settling intervals, plus an MSAA accFocus trace from the verified native focused window. The trace follows at most four reported focus steps, checks window ownership and protected/disabled state, and never enumerates children or searches conversation content. It reports fixed roles/states and runtime equality booleans, never identities, text, values, names or titles. Each sample also records enabled/focusable state, sanitized framework, runtime-identity availability, range read-only state and selection collapse. A sample with verified ownership, focus, identity, a single collapsed selection and explicit range writability can include its own bounded range evidence. Disabled or unverified enabled state stops the trace. A later writable sample never becomes an insertion target; the original rejection and adapter candidate are unchanged. The optional `--teams` launcher mode samples foreground identity every 250 ms for up to 45 seconds, requiring the same Teams HWND/PID across two seconds of observations and a fresh identity check before probing. It never activates a window or inspects other apps' controls while waiting. The additive `targetWait` metadata reports elapsed milliseconds, observation count, whether Teams was seen, and a fixed foreground category. A Teams match does not bypass any protection or writability check. The launcher allows 60 seconds for this mode; ordinary countdown behavior is unchanged. The probe result deadline is seven seconds after acquisition or the focus delay; timeout or comparison failure preserves the initial completed report when available. For a writable owned Chrome target whose document-range identity is unverified, additive `rangeEvidence` compares the document and selection enclosing elements with the original focused editor. Each relationship follows at most four parents in each direction, requiring same-process, enabled, non-password metadata and runtime identity; it reports only fixed relations. Endpoint comparisons report whether the document range is collapsed and contains the selection. Foreground, native focus and focused runtime identity are rechecked before and after; failures discard the observations. No names, text, child enumeration, range mutation or identity values are read into the report. The production containment guard is also evaluated without text reads and reported as `editorRangeScopeVerified`; `editorOwnsDocumentRange` continues to mean exact owner identity equality. The latest owner report established a descendant document owner and same-element selection owner, motivating this guarded correction. A candidate is not insertion authorization. UIA rejection reasons now name the failed check instead of falling back to the Win32 adapter's process-mismatch reason. This is diagnostic-only evidence, not an insertion target resolver. `TYPEEASE_VOICE_FIXTURE=1` in development substitutes a fixed multilingual transcript for held dictation only; Original + Preserve is required, and the writing path also uses a mock provider. Packaged builds ignore it. See [Stage 13B.4](stages/STAGE-13B.4.md) for tests and limitations; real Teams/Word acceptance is pending. Earlier sections below describe historical boundaries.

## Stage 13B.3 diagnostic transport and Copy lifecycle

The diagnostic launcher supplies explicit stdout/stderr pipes to the WinExe helper, waits for stream closure, validates the JSON envelope and prints one formatted report. Empty output, nonzero exit, launch failure, invalid JSON, output over 64 KiB and a delay-plus-ten-second timeout fail visibly. Raw native stderr is drained without being printed. The owner confirmed Teams and Word reports after the repair; native target eligibility and insertion adapters are unchanged.

`PttController.copy()` permits one pending request. Only confirmed native success publishes Copied and schedules dismissal after 500 ms. Failure preserves the transcript for retry. A generation check and request token prevent earlier completions from changing a newer session; cancellation clears the dismissal timer, and repeated clicks during pending copy or confirmation do not write again. The existing renderer displays the feedback and retains Close. See [Stage 13B.3](stages/STAGE-13B.3.md) for validation and the separate Teams/Word blockers.

## Stage 13B.2 development and diagnostics

`scripts/dev.mjs` requires the pinned Electron package to trigger its official lazy installation before electron-vite reads `path.txt`. It checks the extracted version and executable runtime, rejects runtime path overrides, and removes inherited `ELECTRON_RUN_AS_NODE` from the development child. Fresh development launch and restart were verified with an isolated profile, actual renderer/preload and helper, persistent synthetic settings, duplicate-instance rejection and graceful shutdown. Dependency pins, settings v5 and protocol v4 are unchanged.

`npm run voice:diagnose` explicitly starts a one-shot native `--voice-diagnostics` process after a bounded 3–15 second focus delay. It bypasses AgentHost, hooks, settings, audio and clipboard. A background MTA UIA probe has a 1.5 second result deadline. Output contains only sanitized executable/control/framework and boolean pattern, ownership, writable-range and caret metadata with fixed reason codes. Password or unknown protection stops pattern inspection. There are no names, values, text, titles, document contents, transcripts or raw provider errors. `insertionAuthorized` is always false; app policy and auto-insert consent are not evaluated. A native adapter candidate is metadata, not proof of insertion or recording eligibility.

No insertion adapter was broadened. Teams/Word/browser acceptance still requires owner-assisted checks because desktop Computer Use is unavailable. The local fixture preview is separate from Chrome/Edge and real web-app results. See [Stage 13B.2](stages/STAGE-13B.2.md).

Stage 13B.1 changes recording eligibility and two settings surfaces. Teams and Word automatic insertion remains unverified and unsupported by the current native insertion adapter. The desktop test connection failed before any editor was inspected. No Teams chat was opened and no message was sent. See [Stage 13B.1](stages/STAGE-13B.1.md) for exact checks and remaining acceptance work.

Voice UIA eligibility is separate from `VoiceTarget.Capture`: explicit writable range evidence permits recording with Copy, while insertion continues to require the existing native HWND/control/text/selection adapter. Review messages expand inside the captured monitor work area without activation. The selected-app picker uses MenuPopover and persists through the existing settings boundary.

## Stage 13B verification

No application implementation, settings schema or protocol changed in Stage 13B. Development and packaged builds normally share `%APPDATA%\typeease-ai`; retained credentials after reinstall are the existing user's local state. The extracted installer passed resource inspection and a fresh isolated profile showed all 12 providers unconfigured, with empty history, instructions and dictionary. Windows safeStorage encryption is separate from the packaging-exclusion proof.

Teams hosted-WebView ownership checks support selection identity but provide no verified voice composer/caret adapter. VoiceTarget accepts only standard Edit or the narrow `notepad.exe` / `RichEditD2DPT` case. Unsupported targets remain Copy-only. Enabling auto-insert cannot change this boundary. No real Teams draft, microphone or clipboard test was performed. Current checks and media scope are in [Stage 13B](stages/STAGE-13B.md). Historical sections below retain their checkpoint dates.


## Stage 12 policy and release-candidate hardening

Settings v5 adds an optional executable allow-list (default off, maximum 100 basenames).
The main PolicyEngine checks locked exclusions before this restriction and app overrides.
An enabled empty list denies all external capture and PTT targets. Manual voice remains independent.
Settings changes invalidate capture generations, popup state and active PTT, then reconfigure the helper.
PTT waits for configuration before beginning. Native queued probes/hotkeys are generation-bound;
replacement rechecks policy and target identity. Capture timestamps now describe capture start so
late hotkey notifications cannot survive a policy remove/re-add cycle. No protocol version changes.

The release candidate uses Electron 45.6.1, electron-builder 26.18.0, electron-vite 6.0.0,
Vite 8.4.2 and Vitest 5.1.2; development requires Node 22.12+. The per-user Windows x64
installer still includes the self-contained .NET 10 helper. Signing is unavailable and production
updates remain disabled. Packaged QA uses isolated temporary profiles with network/startup writes
blocked and selection/microphone disabled. It does not establish real editor, microphone, clipboard,
clean-install or eight-hour reliability. See the Stage 12 record for measurements and pending checks.

TypeEase AI is an Electron application built with electron-vite, React 18, strict TypeScript and
Tailwind CSS v4, plus (since Stage 2) a native C# helper, `TypeEase.Agent.exe`, for Windows integration.
It follows Electron's recommended security model: a privileged **main** process, a sandboxed **preload**
bridge and unprivileged **renderers**. Only the main process talks to the native helper.

```
┌──────────────────────────── Main process (Node) ────────────────────────────┐
│ index.ts → single-instance lock → settings → window → IPC → tray              │
│ app/lifecycle  app/tray  app/window-state  utils/settings  utils/logging       │
│ ipc.ts: handle(channel) = trusted-sender check + Zod validation + handler      │
└───────────────▲──────────────────────────────────────────┬────────────────────┘
                │ ipcRenderer.invoke(channel, payload)      │ webContents.send("settings:changed")
┌───────────────┴──────── Preload (sandboxed) ─────────────▼────────────────────┐
│ contextBridge.exposeInMainWorld("electronAPI", { app, settings, log, dev })   │
└───────────────▲──────────────────────────────────────────────────────────────┘
                │ window.electronAPI.*
┌───────────────┴──────── Renderer (React, no Node) ────────────────────────────┐
│ App → MainLayout (Sidebar, TitleBar) → Dashboard | History | Settings | Preview │
│ Zustand: uiStore (navigation, persisted) · settingsStore (mirror) · appStore   │
└──────────────────────────────────────────────────────────────────────────────┘
```

```
┌──────────── TypeEase.Agent.exe (.NET 10, no window) ────────────┐
│ message loop: RegisterHotKey (Ctrl+Alt+Space), WH_MOUSE_LL hook  │
│ capture worker → UI Automation (FlaUI) → safe clipboard fallback │
└───────────────▲───────────── stdin/stdout ──────────┬────────────┘
                │ JSON-RPC 2.0, newline-delimited      │ notifications
┌───────────────┴──── Main: helper/ + selection/ ──────▼────────────┐
│ HelperSupervisor (spawn, ping, restart) · RpcClient · SelectionCoordinator │
└───────▲──────────────────────────────────────────────┬────────────┘
        │ selection-button:* (own preload)              │ selection:detected (dev only)
  Floating "Improve" button window                 Main window: Selection Debug panel
        │ click → capture
        ▼
  PopupController (main) ── popup:state / popup:action (own preload) ──▶ Floating assistant window
        │ AIProvider.generate() → AIService → AIManager.provider() (OpenAI / OpenAI-compatible / Gemini /
        │                                      Anthropic, per the active provider; MockAIProvider in tests)
```

See [ipc-protocol.md](ipc-protocol.md) for the helper protocol and stages/STAGE-02.md (local historical record `STAGE-02.md`)
for the capture pipeline.

## Main process

| Module                                  | Responsibility                                                                                                                                                                                                                                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                              | Single-instance lock, app ready, removes app menu, wires window/IPC/tray, applies login item and interface scale on settings changes                                                                                                                                                                          |
| `app/lifecycle.ts`                      | Close-to-tray / minimize-to-tray behaviour, show/hide, `quitApp()`                                                                                                                                                                                                                                            |
| `app/single-instance.ts`                | `requestSingleInstanceLock`; second launch → `showMainWindow()`                                                                                                                                                                                                                                               |
| `app/tray.ts`                           | Tray icon (`resources/tray-icon*.png`), left-click opens, menu Open/Pause(disabled)/Exit                                                                                                                                                                                                                      |
| `app/window-state.ts`                   | Persists bounds + maximized state (debounced), restores only visible bounds                                                                                                                                                                                                                                   |
| `app/bounds.ts`                         | Pure geometry helpers (unit tested)                                                                                                                                                                                                                                                                           |
| `windows/main-window.ts`                | BrowserWindow (frameless + `titleBarOverlay`), loads renderer, security hardening, dev diagnostics                                                                                                                                                                                                            |
| `ipc.ts`                                | All IPC handlers                                                                                                                                                                                                                                                                                              |
| `utils/settings.ts`                     | electron-store persistence, validation, migration, change subscriptions                                                                                                                                                                                                                                       |
| `utils/logging.ts`                      | electron-log to `userData/logs/typeease-ai.log` (5 MB rotation)                                                                                                                                                                                                                                               |
| `helper/helper-supervisor.ts`           | Spawns and supervises `TypeEase.Agent.exe`: ready/config handshake, 5 s pings, crash restart with backoff, graceful stop                                                                                                                                                                                      |
| `helper/rpc-client.ts`                  | JSON-RPC 2.0 client over newline-delimited JSON: framing, Zod validation, id matching, timeouts                                                                                                                                                                                                               |
| `helper/protocol.ts`, `helper-paths.ts` | Method names, envelope/notification schemas, default config; executable lookup and backoff (pure)                                                                                                                                                                                                             |
| `selection/selection-coordinator.ts`    | Shows the Improve button on `selection.available`, runs `selection.capture` on click and opens the assistant popup (Stage 4), keeps the latest capture in memory, forwards it to the debug panel in development                                                                                               |
| `selection/placement.ts`                | Pure button placement (below the selection, flips above, clamped to the work area)                                                                                                                                                                                                                            |
| `windows/selection-button-window.ts`    | Non-activating, always-on-top button window sized to the pill                                                                                                                                                                                                                                                 |
| `windows/popup-window.ts`               | Stage 4: pre-warmed, non-activating assistant window (`focusable: false`, `showInactive`); validates popup actions                                                                                                                                                                                            |
| `windows/positioning.ts`                | Stage 4: pure popup placement in physical pixels (below / flip above, work-area clamp, per-monitor scale, resize keeping the edge next to the selection)                                                                                                                                                      |
| `popup/popup-controller.ts`             | Stage 4: popup state (pure reducer in `shared/popup/state.ts`), generation with cancellation, dismiss, pin, drag, copy                                                                                                                                                                                        |
| `popup/dismiss-policy.ts`               | Stage 4: pure outside-click / foreground-change rules                                                                                                                                                                                                                                                         |
| `ai/`, `language/`, `storage/`          | Stage 4–7: `AIProvider`, `AIService`, `AIManager`, the provider registry + adapters (OpenAI, OpenAI-compatible, Gemini, Anthropic), `MockAIProvider`, model discovery, prompts, cache, errors; language detection and script guard; per-provider encrypted key storage (see the Stage 5 and Stage 7 sections) |

### Window

- `titleBarStyle: "hidden"` makes the window frameless; `titleBarOverlay` (48px, background-coloured)
  draws native Windows caption buttons. The renderer title bar is a drag region and reserves the
  overlay width with `env(titlebar-area-width)` (`pr-titlebar-controls` utility).
- Default 1100×720, minimum 900×600. Bounds persist in `window-state.json`.
- Renderer target: dev `ELECTRON_RENDERER_URL + "main/index.html"`; production
  `out/renderer/main/index.html` via `loadFile`.

## IPC contract

Defined in `src/shared/types/` and implemented in `src/main/ipc.ts`.

| Channel                                                | Direction            | Payload / result                                                   |
| ------------------------------------------------------ | -------------------- | ------------------------------------------------------------------ |
| `app:get-info`                                         | invoke               | → `AppInfo` (versions, platform, stage)                            |
| `app:get-status`                                       | invoke               | → `{ status: "active" \| "paused" }`                               |
| `app:hide-to-tray`                                     | invoke               | hides window to tray                                               |
| `app:quit`                                             | invoke               | quits the app                                                      |
| `app:open-logs-folder`                                 | invoke               | → `{ ok, error? }`                                                 |
| `settings:get`                                         | invoke               | → `Settings`                                                       |
| `settings:set`                                         | invoke               | `SettingsUpdate` (Zod discriminated union) → `Settings`            |
| `settings:reset`                                       | invoke               | → `Settings` (defaults)                                            |
| `settings:changed`                                     | main → renderer      | `Settings`                                                         |
| `log:write`                                            | invoke               | `LogEntry` (level, ≤500-char message, primitive meta)              |
| `dev:toggle-devtools`                                  | invoke               | development builds only                                            |
| `helper:get-status`                                    | invoke               | → `HelperStatus` (state, pid, version, hotkey, autoDetect)         |
| `helper:status-changed`                                | main → renderer      | `HelperStatus`                                                     |
| `helper:restart`                                       | invoke               | stop + start the helper                                            |
| `selection:get-debug`                                  | invoke               | development only → latest capture (with text) + recent metadata    |
| `selection:detected`                                   | main → renderer      | development only, latest capture                                   |
| `selection:clear`, `selection:set-strategy`            | invoke               | development only                                                   |
| `selection-button:state`                               | main → button        | `idle`                                                             | `busy` | `done` | `error` |
| `selection-button:activate`, `:hover`, `:resize`       | button → main (send) | accepted only from the button window                               |
| `popup:state`                                          | main → popup         | `PopupState` (the popup renderer is a pure view of it)             |
| `popup:action`                                         | popup → main (send)  | `PopupAction` (strict Zod union), accepted only from the popup     |
| `ai:get-status`, `ai:remove-key`, `ai:test-connection` | invoke               | → `AIStatus` (masked key, connection state, models)                |
| `ai:save-key`                                          | invoke               | `{ key }` → `SaveKeyResult` (write-only: the key never comes back) |
| `ai:status-changed`                                    | main → renderer      | `AIStatus`                                                         |

Every handler rejects calls that are not from the main window's top-level frame on the expected origin
(`file://` in production, the dev-server origin in development).

## Settings

`src/shared/settings/settings.ts` is the single schema (version 2):

```ts
general:    { launchAtStartup: false, closeToTray: true, minimizeToTray: false }
language:   { interface: "en" }
appearance: { theme: "dark", interfaceScale: 90 | 100 | 110, reduceMotion: false }
selection:  { enabled, showButton, hotkeyEnabled, minLength: 2 /* Improve button only */, pause, appRules, knownApps }   // Stages 2–3
privacy:    { keepHistory: true }   // preference only; history arrives later
```

Invalid stored values fall back to defaults; files from an older version start from defaults.
`launchAtStartup` is applied with `app.setLoginItemSettings` in packaged builds only.
`interfaceScale` is applied with `webContents.setZoomFactor`; `reduceMotion` toggles a CSS class.

## Security

- `contextIsolation`, `sandbox`, `webSecurity` on; `nodeIntegration` off; DevTools disabled when packaged.
- Strict CSP in `index.html`: `default-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'`.
  A dev-server-only Vite plugin relaxes `script-src`/`connect-src` for React Refresh and HMR.
- `window.open` denied, foreign navigation blocked, `<webview>` blocked, all permission requests denied.
- No application menu (removes reload/devtools accelerators from production).
- Fonts and icons are bundled. No remote content is loaded.
- Logs never contain user text; settings never contain secrets.

## Renderer and design system

- `src/shared/design/tokens.css` defines the palette, typography, radii, shadows and motion inside
  Tailwind v4 `@theme` (default palette disabled). `src/renderer/main/index.css` imports Tailwind and
  the tokens, adds `@source` for `src/shared`, base styles and utilities (`drag-region`, `no-drag`).
- Shared components in `src/shared/ui` (Button/IconButton, Card, Badge, Chip, Toggle, Skeleton, Toast,
  Input, Kbd, SegmentedControl, EmptyState, BrandMark), all shown in the dev-only Design Preview.
- Navigation is state-based (Zustand `uiStore`), not URL-based, so the CSP and `will-navigate` guard
  stay simple. In-app shortcuts are window-local `keydown` handlers (no global hotkeys).

## Stage 3: detection pipeline and state

```
helper (hook thread → 250 ms settle → capture worker)
  probe: app mode → security filter → move/scrollbar checks → UIA → element/text checks → visible & near
         → duplicate filter ──▶ selection.probe (always) + selection.available (offerable)
main: SelectionCoordinator
  selection.available ─▶ PolicyEngine.allowsAutoDetection ─▶ DetectionController (active?) ─▶
  SessionTracker (2 s duplicates, one session) ─▶ SelectionButtonWindow.showFor (single window)
  foreground.changed ─▶ cancel stale session · pointer.down ─▶ dismiss · selection.probe ─▶ Lab (20)
DetectionController (persisted in settings.selection.pause / enabled) ─▶ tray icon+menu, renderer status,
  helper config (autoDetect off while paused/disabled; hotkey off only when disabled)
```

| Module                                                     | Responsibility                                                                                                |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `selection/policy-engine.ts` + `app-rules.default.ts`      | Effective per-app mode (defaults, user overrides, locked security rules) and the rule list sent to the helper |
| `selection/detection-controller.ts` + `detection-state.ts` | Active / Paused / Disabled, persistence, timed auto-resume                                                    |
| `selection/helper-config.ts`                               | Builds `config.update` (hotkey, autoDetect, apps, detection limits)                                           |
| `selection/selection-session.ts`                           | Active session and 2 s duplicate window                                                                       |
| `app/tray.ts`                                              | Menu: Open, status, Pause 15 min / 1 h / until resumed, Resume, Enable/Disable, Settings, Exit                |

Settings additions (`selection`): `enabled`, `minLength`, `pause {mode, until}`, `appRules` (overrides),
`knownApps` (recently detected app names). Main-only fields are written with `updateInternal`.

## Native helper

- Project: `native/TypeEase.Agent` (solution, app, xUnit tests). C# .NET 10 (`net10.0-windows`), WinExe
  (no console or visible window), Per-Monitor-V2 DPI manifest, CsWin32 for Win32 declarations, FlaUI.UIA3
  for UI Automation. Requires the .NET 10 Desktop Runtime (FlaUI uses Windows Forms).
- Published to `resources/native/` (`npm run native:build`, also run before `npm run dev` when sources
  changed). Packaged builds load it from `resources/app.asar.unpacked/resources/native/`.
- Lookup order in development: `TYPEEASE_AGENT_PATH` → `resources/native` → `dotnet build` output.
- The helper never writes anything but JSON-RPC to stdout, never logs selected or clipboard text, and exits
  on stdin EOF, on `shutdown`, or when its parent PID exits.
- Clipboard fallback rules: password fields never; allow-listed apps only; snapshot first; sequence
  number must change; restore only if unchanged since our copy; fail closed when anything is uncertain.

## Stage 4: floating assistant (mock AI)

```
Improve click / Ctrl+Alt+Space ─▶ SelectionCoordinator: selection.capture ─▶ hide button
  ─▶ PopupController.open(capture, anchor)            (failure → openError with Retry = capture again)
       positionPopup(selection rect | mouse-up point, displays, card) ─▶ PopupWindow.show (showInactive)
       popupReducer("open") ─▶ popup:state ─▶ renderer
       MockAIProvider.generate(request, AbortSignal): start → delta… → done ─▶ popup:state (streaming)
popup:action (mode, variation, language, Show changes, pin, copy, retry, close, open-app, resize, drag)
  ─▶ PopupController.handleAction        copy ─▶ HelperSupervisor.copyText ─▶ clipboard.copy (helper)
pointer.down ─▶ outside click? (300 ms grace, not pinned, not dragging) ─▶ close
foreground.changed ─▶ other window? close (pinned: "Selection changed", Copy only)
```

- **One window, pre-warmed.** Created hidden at startup and shown with `showInactive()`. `focusable: false`
  keeps keyboard focus and the selection in the target app. Frameless, transparent, `skipTaskbar`,
  always on top at the `pop-up-menu` level. The window is the 380 px card plus transparent insets
  (`POPUP_INSETS`) for the shadow.
- **Main owns all state.** `shared/popup/state.ts` is a pure reducer; the renderer only renders
  `PopupState` and sends actions. A new selection refreshes the popup in place: new session id, the
  previous generation is aborted, pin / mode / output language / Show changes are kept, no hide and show.
- **Height** follows the content (180–380 px). Growing enlarges the window first; shrinking animates the
  card first. When the popup sits above the selection the card is anchored to the window bottom, so the
  edge next to the selection never moves. After a user drag the popup keeps its position (also across
  refreshes) until it closes.
- **Providers.** `AIProvider.generate()` yields `start` / `delta` / `done` and must stop with
  `GenerationCancelledError` when its signal aborts. Stage 5 adds a real provider behind the same interface.
- **Clipboard.** Opening the popup never touches the clipboard. Copy goes through the helper method
  `clipboard.copy` (protocol v3), only on an explicit click.
- **Acrylic / Mica: not used.** Windows applies the backdrop to the whole transparent, rectangular window,
  including the shadow insets, which shows as a grey frame around the rounded card. The card uses an opaque
  token surface (97 %) instead. Revisit only if the window is shrunk to the card and DWM draws the shadow.
- **Apply** (text replacement) is not implemented: the button is disabled with "Available in Stage 6", and
  no replace channel exists.

## Stage 5: AI engine (OpenAI) and language detection

```
PopupController ── AIProvider.generate(request, signal) ──▶ AIService
   request = text, mode, outputLanguage,                      │ auth block (after 401, until the key changes)
             local detection (language, script, confident)    │ LRU cache: 100 entries / 30 min, SHA-256 key of
                                                              │   prompt version + provider + model + mode + target + text
                                                              │ 20 s timeout per attempt (AbortController)
                                                              │ ≤ 1 automatic retry with backoff (server/timeout only)
                                                              │ script guard → ≤ 1 strict retry → "Language may have changed"
                                                              ▼
                                         OpenAIProvider (or MockAIProvider in tests / TYPEEASE_AI_PROVIDER=mock)
                                              │ buildPrompt(): system + mode + preserve/translate rules,
                                              │   selection in <selected_text> (untrusted, delimiter neutralised)
                                              ▼
                     OpenAI SDK responses.create({ model, instructions, input, stream: true, store: false,
                       reasoning: { effort: "none" }, max_output_tokens: ~input×2+200 (capped),
                       text.format: json_schema "typeease_rewrite" strict {detectedLanguage, script, text} })
                                              │ Electron net.fetch (system proxy), maxRetries 0
                     stream: response.output_text.delta → partial-json → "language" event (badge) + text deltas
                             response.completed → Zod-validated answer → done(text, language, usage)
                             response.failed / incomplete / error → AIError
```

**AIProvider events:** `start`, `language` (model's identification of the input language), `delta`, `restart`
(a retry replaces the streamed text), `done` (text, warning, language, usage). Providers must throw
`GenerationCancelledError` when their signal aborts. `supportsVariations` is false for OpenAI (real variations
arrive in a later stage).

**Local language detection** (`src/main/language/`, < 1 ms typical): Unicode script counts → Hindi
(≥ 60 % Devanagari), mixed (Devanagari + Latin), Urdu/Arabic, Bengali, Punjabi, Gujarati, Tamil,
Russian/Ukrainian, Chinese/Japanese/Korean; Latin text → Hinglish lexicon (≥ 2 strong words, ratio ≥ 25 %,
ambiguous words weighted ½) → tinyld (en, fr, de, es, pt, it, nl with a confidence margin) → otherwise
`unknown` ("Auto"; the model decides and the badge updates).

**Script guard** (`script-guard.ts`): compares the expected script/language (input, or the explicit output
language) with the result: Latin stays Latin, Devanagari stays Devanagari, mixed keeps Devanagari and its
English technical terms, Hinglish keeps Hindi words, confident European languages do not switch.

**Errors** (`ai/errors.ts`, copy in `shared/ai/errors.ts`): offline, auth (blocks further requests, Open
Settings), not-configured, model-access, rate-limit (Retry disabled until retry-after), quota, server,
timeout, bad-request, bad-response. All rendered inside the existing popup error panel.

**Key storage** (`storage/`): `SecretStore` validates the key, encrypts with `safeStorage` (DPAPI on Windows),
and writes ciphertext + last 4 characters to `secrets.json` (electron-store, main only); the renderer only ever
sees the masked form. Stage 7 generalized this to **one key per provider** and replaced the single
`AIConnection` with `AIManager` (see the Stage 7 section): `AIManager` now owns key save/test/remove, active
provider + model, and model discovery, and runs Test connection via each provider's model-list endpoint (no
text, no tokens). Model tier: `settings.ai.modelTier` (fast / quality) still selects the OpenAI model from
`config/models.ts` when no explicit model is chosen.

## Stage 6: Apply (clipboard-safe text replacement)

```
Popup Result → user clicks Apply → popup:action {apply} → PopupController.apply()
  env.applyText(storedCapture, result) → ApplyFlow.buildReplaceRequest (from the capture, not the renderer;
                                          keeps the selection's edge newlines) → HelperSupervisor.replaceText
  ─▶ text.replace (helper, capture worker): TextReplacer
       verify: foreground == target? → focused element (non-password, enabled, same process, runtime id)?
               → selection still == expected? (UIA: re-read; clipboard: re-copy and compare) — else fail closed
       replace: release modifiers → snapshot clipboard → WriteReplacementText (CRLF, excluded from history/
                cloud/monitors) → SendInput Ctrl+V → wait → confirm via caret context (UIA) → restore the
                snapshot only if the clipboard sequence number is unchanged (user Ctrl+C is never lost)
       ◀─ { outcome, method, clipboardRestore, reason }
  PopupController maps the outcome: applied (undo hint, close) · selection-/target-changed/elevated (blocked,
  Copy offered) · unsupported/failed (auto-copy, "copied instead")
```

- **All Windows input is in the helper.** The renderer never simulates keystrokes or touches the clipboard;
  the `apply` action carries no data. Replacement uses normal editing (paste, or a ≤ 500-char Unicode-typing
  fallback on UIA sessions), never UIA `ValuePattern.SetValue`, so the target keeps its own undo history.
- **Fail-closed verification** (`Replace/TextReplacer.cs`): target window, elevated check, focused-element
  identity (UIA runtime id), and selection re-verification (UIA re-read, or a fresh clipboard copy compared
  to the captured text). Any uncertainty aborts without replacing.
- **Clipboard safety** (`Clipboard/ClipboardVault.cs`): snapshot every preservable format, set the temporary
  replacement text excluded from Win+V history / cloud clipboard / monitors, restore only when the sequence
  number is still ours (a user Ctrl+C during Apply is preserved). Covered by native round-trip and race tests.
- **Apply flow** (`src/main/selection/apply-flow.ts`): builds the request, preserves edge newlines, keeps
  in-memory session outcome counts, logs outcomes/lengths only (never text).
- Apply is independent of the AI provider: it replaces whatever result the popup is showing (mock or OpenAI).

## Stage 7: Multi-provider AI integration

TypeEase AI is no longer OpenAI-only. A **provider registry** + adapters let the user connect any of 11
providers with their own key. `AIService` (cache, timeout, script guard, cancellation, normalized events) and
Apply are unchanged — only the provider behind it varies.

```
AIService.provider ◀── AIManager.provider()  (reads ai.activeProvider / ai.models / ai.config from settings)
   openai       → OpenAIProvider              (Responses API, structured JSON, store:false)   ┐
   openai-chat  → OpenAICompatibleProvider     (Chat Completions; plain text)                  │ one AIProvider:
   gemini       → GeminiProvider               (native streamGenerateContent, SSE)             │ start/language/
   anthropic    → AnthropicProvider            (native /messages, SSE content_block_delta)     ┘ delta/restart/done
AIManager also: per-provider keys (SecretStore), status, testConnection (model-list, no text),
                discover (models/discovery.ts, 30-min cache), setActive/setModel/setConfig
```

**Providers and protocols.** OpenAI uses the Responses API (preserved). OpenRouter, Qwen, Z.ai, DeepSeek,
Groq, Cerebras, Mistral and Custom all speak OpenAI-compatible Chat Completions through one reusable transport
(`providers/openai-compatible-provider.ts` + `fetch-adapter.ts` + `transport.ts`). Google Gemini and Anthropic
Claude have **native** adapters (their own request bodies and SSE event types, not the OpenAI shim). The
registry (`providers/registry.ts`) is the single source for endpoints, auth style, curated model IDs and
capabilities. Because open models rarely honour strict JSON schemas, every non-OpenAI adapter asks for **plain
text**, takes the language badge from on-device detection (the script guard still validates), and tolerantly
strips any stray fence/JSON/quotes (`extractPlainText`). All adapters normalize to the existing `GenerateEvent`
union, so the popup never sees a provider's raw API shape.

**Keys.** `SecretStore` holds one `safeStorage`-encrypted key **per provider id** in `secrets.json` under
`keys.{providerId}` (migrating the Stage 5 single `openaiApiKey`). The renderer only ever receives the masked
form (`••••••••••••abcd`); no plaintext fallback.

**Model discovery** (`models/discovery.ts`). Per-protocol `/models` parsers: OpenRouter reports pricing
(`prompt`/`completion` per-token strings → free/paid, `:free` suffix, `-1` router sentinel → unknown); other
OpenAI-list endpoints give model IDs with **unknown** pricing (prices are never invented); Gemini filters to
models that support `generateContent`; Anthropic lists IDs with display names. Non-text models (whisper, tts,
embeddings, image, rerank, guard) are filtered out. Results feed the model picker's All/Free/Paid/Unknown
filters and are cached (30 min, manual Refresh).

**Settings → AI** renders entirely from shared descriptors/statuses (`shared/ai/providers.ts`): a privacy
banner, a default-provider card, a provider grid, a per-provider config panel (extra fields, key
save/replace/remove, Test connection) and a model picker. `AIManager` validates custom base URLs
(`transport.ts`: https only, except `http://localhost`/`127.0.0.1` in dev). Connection tests and discovery
list models only — the user's selected text is never sent to them. IPC is renderer↔main (`ai:*` channels);
the native helper and its JSON-RPC protocol (v4) are unchanged in Stage 7.

**Live verification (2026-12-05, user's own OpenRouter key).** Save key → masked + encrypted; set as default +
Test connection → connected via a real `GET /models` (420 models, no text sent); model discovery + free filter;
Improve on a real Notepad selection streamed a genuine result (English "need" → "needs"; Hinglish "…aane me…"
→ "…aane mein…", kept as Latin-script Hinglish, script guard passed). **OpenRouter is the only live-tested
provider.** OpenAI, Gemini, Anthropic, Qwen, Z.ai, DeepSeek, Groq, Cerebras, Mistral and Custom are
implemented and unit-tested against mocked HTTP, but not yet live-tested (no keys). See
`docs/stages/STAGE-07.md` for the provider table.

## Stage 8: Variations, comparison and Settings → AI redesign

```
Popup action (chip / mode / language / More / select alternative)
  └─ PopupController.handleAction ── batch(): every reducer event of one action → ONE view.send
       ├─ session cache (per selection; key = text hash + PROMPT_VERSION + provider + model + style + language)
       │     hit  → "cached-result" (instant, no request)
       │     miss → loading (result area keeps its height) → 150 ms switch delay → AIService.generate
       │            → AIManager.provider() (active provider) → stream → done → cache
       └─ More variations → AIService.generateAlternatives (auth block, 30 s timeout, retry, script guard)
             → adapter.generateAlternatives (OpenAI json_schema · Gemini responseSchema · Anthropic forced
               tool call · Chat json_object where supported) → parseAlternatives (validated) → 2 extra chips
```

- **Variations** are prompt-level (`prompts/variations.ts` replaces the mode instruction; language rules are
  unchanged), so every adapter supports them with no transport change. `cacheKey` ignores the mode when a
  variation is set.
- **Cancellation**: each request has its own AbortController and a `stillCurrent` check; superseded switches
  within 150 ms never reach the provider; alternatives have a separate controller and are reset/cancelled when
  the mode or output language changes, on a new selection and on close.
- **Comparison**: `shared/popup/diff.ts` — Intl.Segmenter tokens (Devanagari/CJK/RTL aware), punctuation
  tokens, whitespace-insensitive and case-sensitive comparison, prefix/suffix trim + Uint16 LCS, grouped
  removed→added regions; rendered by `DiffView` (green background for added, red strikethrough for removed).
- **Popup geometry**: width 380; height up to 420 and never more than the work area (`maxCardHeightDip`,
  `PopupState.maxCardHeight`, positioning clamp). The result area is the only shrinking/scrolling part.
- **Settings → AI**: `screens/settings/sections/ai/model.ts` (pure view model: organize providers into default /
  connected / grouped available, filter and format models — never inventing prices), `ai/parts.tsx`
  (presentational, container-query responsive), `AiSection.tsx` (IPC container, Change-provider menu,
  configuration `Drawer` with key manager, provider-specific fields and the model selector).
- **Provider checks**: registry `keyCheckPath` (OpenRouter `GET /key`) because OpenRouter's model list is
  public; registry `regions` (Qwen) map a region to its endpoint; registry `capabilities.jsonMode`; Custom
  `headers` field validated by `parseCustomHeaders` (no credential-like names; config is not encrypted).

## Stage 10

A selection opens a writing session with the normalized foreground executable’s writing default, or the global default. Explicit changes belong to that session. Requests carry mode, tone, variation and language into the existing provider manager, streaming and ScriptGuard flow. Cache entries distinguish tone and app context. Detection rules remain independent.

Settings schema v4 adds global and per-executable writing defaults. Migration preserves recognized fields and individual valid map entries. Electron’s nativeTheme owns the selected theme and the renderer palettes follow its color scheme. The main window also updates its native title-bar colors on theme changes.

The main build emits versioned SQL beside the main bundle and loads sql.js via CommonJS. Database initialization resolves assets independently of the launch directory. The database tracks pending changes and saves through a temporary file. Close flushes outstanding writes and leaves failed saves available for retry. History and Dashboard surface failed reads.

On Apply the helper checks window and process ownership, focus, runtime identity when available and the expected selection. It checks again before fallback input. Keyboard fallback accepts printable single-line text only. The helper tracks clipboard changes through staging and restoration. Failed replacement leaves the output available for explicit copying.

## Stage 10.5B: reply, summarize, explain and explicit read-only capture

Stage 10.5B extends this pipeline with `shared/ai/content-actions.ts`, action-specific subtype validation and shared source-only drafting prompts in `prompts/content-actions.ts`. Smart Reply responds to incoming text; Summarize and Explain operate on the selection. They do not reuse the editing instruction that requires a rewrite. Reply prompts prohibit invented agreements, deadlines, completed work and user facts; missing context calls for a neutral acknowledgment or clarification. Explanation background must be labeled separately. These are model instructions, not verified guarantees of model output.

All four provider protocols retain the existing adapters, streaming, abort, retry and ScriptGuard paths. AIService and popup cache keys include content subtype and applicable instruction/preferences, source, language and provider/model context. Prompt version is 4. Explicit reply style overrides preferred tone; all content subtypes override saved preferred length. Explicit language remains authoritative. No provider/model IDs or credentials change. Existing bounded output-token calculations and provider caps remain; no chunking or automatic long-document requests were added. The global 4,000-character input maximum and earlier minimum-length validation remain.

Read-only capture is permitted only for explicit `hotkey` capture and successful UIA selection with known non-password, enabled, focusable Edit/Document properties. Document controls lacking ValuePattern are treated conservatively as read-only. Automatic probing and replacement use the default rejecting policy. A known read-only result never enters clipboard fallback. UIA text allocation across multiple ranges is bounded at the existing 100,000-character safety ceiling plus one overflow character; native configured limits and the popup/service limits reject oversized input rather than sending a truncated selection. This is not a compatibility claim for any particular browser, mail or PDF app.

Popup state carries `readOnly`, `contentSubtype`, `customReply` and `choose-action`. Read-only captures invalidate Apply and wait for an explicit subtype; language changes or Retry cannot trigger generation before selection. Content actions stay Copy-only even when their original capture was editable. Custom Reply uses InstructionEditor and the existing invalidate-before-focus handoff. Back returns to the chooser without generation. Controller Apply rejects both read-only state and content modes independently of selection validity. No new native input, sending or target navigation path exists.

Content/read-only actions never add source/result to text History, regardless of Keep History. Copy usage records retain action metadata and accurate subtype labels; their source/result strings are empty and `storeText` is false. The main history writer independently gates insertion on that flag. Instructions stay session-only. The two caches remain bounded and memory-only. Ordinary action history continues to follow existing privacy settings.

## Stage 10.5A: explicit instructions and preferences

`shared/settings/writing-style.ts` owns bounded validation, defaults and additive normalization. Settings version 5 preserves unrelated settings when migrating versions 1-4. Writing defaults exclude the session-only `custom-instructions` action. `prompts/personalization.ts` places safety and precedence rules in system instructions and personal data in user JSON across all four provider protocols. AIService and PopupController cache identities include custom instructions and enabled preferences; raw instruction text is not a cache key. Preference updates cancel in-flight work and clear the popup session cache.

The normally non-focusable popup temporarily becomes focusable for InstructionEditor. PopupController invalidates selection before enabling focus, retains the captured target/session in memory and blocks Apply internally. Back/Generate remove focusability without restoring external focus. Copy is explicit; a new capture is required for Apply. Session IDs reject stale editor submissions. Native replacement checks are unchanged.

Writing Style is an ordinary local settings section, not encrypted storage. It never learns from other content. Disabled preferences are omitted from prompts. Saved language is offered as a deliberate popup choice. Instructions and dictionary terms never enter diagnostic logs; custom instructions are not added to history. Existing history rules continue to govern source/result text.

Precedence is safety/output format, then current action/variation/explicit language, then resolved per-app/global initial mode, enabled personal preferences and source defaults. Grammar omits tone, length and freeform preferences. Shorten and Expand omit conflicting preferred length; explicit tone modes/variations omit preferred tone. Protected vocabulary matches without case and preserves the source spelling.


## Stage 10.5C: provider menu, Grok and transliteration

The provider card keeps its rounded overflow boundary. ChangeProviderMenu renders the shared MenuPopover into document.body with fixed viewport coordinates. menuPosition flips above when needed, clamps horizontally/vertically and bounds the independently scrolling menu to 360 DIP. Resize and captured scroll events update placement. Selected-item focus, arrows, Home/End, Escape, Tab and outside-pointer dismissal are local to the menu. The model Drawer already uses a portal and bounded scrolling; no related clipping defect was found. Design Preview includes the shared menu.

Provider ID xai reuses OpenAICompatibleProvider, SecretStore and generic provider settings. Its base is https://api.x.ai/v1; Chat Completions streams through the existing OpenAI SDK. GET /models discovery filters image/video/embedding/audio IDs. The curated grok-4.7 fallback has unknown pricing; discovery and manual IDs remain available. No duplicate adapter, credential channel or automatic provider fallback was added. API claims were checked against official documentation on 7 December 2026; live requests were not made.

The session-only transliterate mode carries a strict hi-latin-to-deva or hi-deva-to-latin direction. The shared direction mapping identifies source/target scripts and output language. Explicit direction overrides detected and selected output language in all shared prompt builders and generation metadata. Prompts perform Hindi script conversion only; enabled dictionary entries are the only applicable writing preferences. Other modes retain their prompt and preference behavior. Prompt version is 5; both memory caches distinguish direction, source, provider/model, language and preferences. The mode cannot become a saved initial mode and does not request rewrite alternatives.

AIService validates direction, variation exclusion and the existing input bounds before invoking a provider. ScriptGuard accepts authorized conversion only on explicit transliteration requests. It checks the target script and preserves source numbers, URLs/email, known technical terms and enabled dictionary spellings; ordinary guard behavior remains. This is a heuristic, not proof of pronunciation or meaning. Existing retry, warning, cancellation and stale-result rules remain.

PopupController accepts direction changes only for the current captured session, cancels prior generation and clears alternatives. A result label and compact selector show the direction. Writable Apply still uses the unchanged native identity/selection/clipboard guards; read-only and instruction-invalidated captures remain Copy-only. Read-only capture alone makes no request. Read-only actions never store source/result in text History; writable transliteration follows existing History preferences. No automatic send or new native command exists. Settings remain v5 and native protocol v4. See stages/STAGE-10.5C.md for checks and limits.

## Stage 10.5D: voice typing

Historical manual-only design; Stage D.1 below supersedes the shortcut and background insertion restrictions. The manual drawer still uses the foreground-only boundary described here.

Voice typing is a main-window Drawer, independent of the selection popup. Explicit Record arms a UUID-owned VoiceSession, then renderer VoiceRecorder requests audio-only media and records bounded WebM/Opus in memory. Stop releases tracks before uploading one clip through strict voice IPC and main FileTranscriber. Transcription routes in the provider registry are separate from writing routes: only OpenAI/Groq file transcription is exposed. Encrypted SecretStore keys are reused; model IDs are editable independently of writing models. There is no transcription retry/fallback or audio file on disk.

Main owns session identity, AbortController, original/result and Copy selection. Limits are two minutes, 8 MB, 12,000 transcription characters, existing 4,000 writing characters and 2,000 instruction characters. Operations abort after 60 seconds. Both Electron permission handlers require enabled voice, an explicitly armed session, the foreground visible main window and audio-only permission. Blur/hide cancels capture and pending work; close/new session/disable clears review. Late grants/completions are rejected and resources released. The existing globalShortcut facility opens the drawer only; it never starts the microphone.

Optional rewriting reuses AIService/AIManager, personalization, dictionary and language/script guards. Output conversion is explicit, including Stage C Hindi-to-Latin transliteration. Voice text is not sent to local History. Existing AIService memory caching still applies to optional writing. Cloud audio/text is subject to the chosen providers' policies. No Insert exists: current native text.replace proves selection identity, not a safe arbitrary caret. Only an explicit Copy action uses existing helper clipboard.copy. Native protocol remains v4; settings remain v5 with additive disabled-by-default voice settings.

See Stage 10.5D (local historical record `STAGE-10.5D.md`) for provider research, exact deterministic results, synthetic Electron UI checks and unverified hardware/live-provider checks.

## Stage 10.5D.1: held background voice

Electron's registered global shortcut calls PttController without showing or focusing the main window. Native voice.begin validates the held Ctrl/Alt/configured letter and a safe editable foreground target. Only during that session, a 25 ms timer polls those keys; release of any key emits voice.phase/released. After release it checks foreground/lifetime at 100 ms without polling keys. A session-only foreground WinEvent listener invalidates even a brief switch away and back, independent of selection detection's optional mouse hook. No keyboard hook or key history is introduced. Timers and WinEvent registration end on cancellation/completion; session lifetime is bounded.

After native validation plus a 200 ms deliberate hold, main shows a separate 280×64 DIP transparent, nonfocusable window using showInactive. Physical target coordinates are converted to DIP and clamped to the matching work area. Its sandboxed isolated preload exposes only state/report/cancel/copy. An in-memory session partition grants audio only to that exact visible window, trusted top frame/URL and main-authorized preparation state. There is a 12-second preparation timeout. VoiceRecorder provides actual RMS activity, elapsed time, in-memory WebM and track/context cleanup. No synthetic animation substitutes for audio activity. Reduced motion disables transitions/spinning while preserving signal level.

Background VoiceSession is separate from the foreground manual drawer. Main owns phase, session UUID, preference snapshot, text and generation checks. Release stops capture before a single upload. Transcription and optional improvement reuse Stage D adapters/AIService; writing provider selection stays independent. Late permission/audio/provider results cannot revive a cancelled generation. Settings changes, helper failure, lock/suspend, renderer loss and target changes cancel safely. Existing text can remain available for explicit Copy after a visible cancellation; no automatic clipboard copy occurs.

Auto-insertion defaults false. VoiceTarget supports standard Win32 Edit controls only, with known UIA editable/nonpassword/enabled/focusable properties and runtime identity. It snapshots HWND/PID/control/full text/selection and revalidates before clipboard staging and paste. Password/read-only styles are rejected before reading text. VoicePaste accepts restorable clipboard formats, checks ownership sequences and restores only its own clipboard update. A bounded synchronous WM_PASTE is addressed to the verified Edit HWND; exact resulting text and collapsed caret are checked. No blind Ctrl+V, SendInput, SetValue or Enter is used. Unverified outcomes explicitly tell the user to check the target/clipboard before copying. Browser editors, RichEdit and other unsupported controls remain Copy-only when their editable/nonpassword properties are known. Unknown or unsafe fields cannot start capture.

The helper protocol remains v4 with additive voice methods; an older helper rejects them and the manual drawer remains available. The updated helper must be published and restarted before native PTT can work. See Stage D.1 evidence (local historical record `STAGE-10.5D.1.md`) for limits and the locked shared publish result.

## Stage 10.5E: approved two-key voice activation

Electron still owns registered hotkeys, with new-user Ctrl+Space and approved Ctrl+F9/F10/F11. Settings normalization retains legacy Ctrl+Alt+letter; the update boundary permits a legacy binding only if unchanged. No settings/protocol version bump is needed for additive holdMs (200-350, default300). Global voice registration pauses while the main window is focused and resumes on blur, keeping the recorder usable without arming media. Manual recording retains foreground-only permission.

Native VoiceHold resolves configured key codes and checks their high bits every25ms only during a hold. A temporary WH_KEYBOARD_LL hook is installed before slow target validation and vetoes new unrelated/injected keydowns. It never swallows input or records/transmits key values. Extra held modifiers reject activation; third-key input invalidates the session; any required release ends capture. Hooks dispose on release/cancel/timeout/exit; foreground monitoring continues during processing. There is no always-on keyboard hook or broad key polling. Detection begins only after Electron activation and IPC; keys already released before installation cannot be reconstructed.

Modifier-only, Windows-key, Alt+Space, Shift+CapsLock, Tab and F12 bindings are unsupported. This deliberately limits new assignments to four presets; the custom recorder accepts only those approved combinations. Modern Notepad/RichEdit and browser editors still lack a proven identity/text-range/paste/undo contract; the standard Edit insertion boundary is unchanged. No SetValue, guessed offsets, Enter or automatic send was added.

## Stage 10.5E.1: activation timing and release latching

Main starts a monotonic timer immediately before `voice.begin`. On its reply, only the remaining configured hold duration is awaited (rounded up to a millisecond). Preparation requires both native target validation and elapsed hold time, plus the existing generation/active checks. A late native reply or release during validation cannot revive a cancelled session. The threshold is measured from the main callback, not a hardware timestamp. No microphone is opened during validation or the hold.

The existing active-hold hook now observes key-up and system-key-up as well as key-down. `VoiceKeyState` retains two monotonic booleans: a configured key was released, and input invalidated the hold. Release/repress between timer ticks cannot erase release. Unrelated keydowns or injected events invalidate; unrelated physical releases do not. The helper checks these flags after UIA validation, during the hold, and at insertion validation/paste boundaries. Hook lifetime and pass-through behavior are unchanged. No key history, reconstruction, transmission or idle monitoring was added. Events before hook installation remain unknowable; physical timing and accessibility need acceptance testing.

Modifier-only activation was evaluated but not added: a detector installed after a registered nonmodifier shortcut cannot detect the pair itself. An enabled-time monitor could recognize a pair but cannot predict a third key after the activation threshold or guarantee Windows/layout intent. Ctrl+Alt also overlaps AltGr. There is no suppression or remapping fallback.

The original E.1 review retained the standard `Edit` boundary. The 8 December follow-up adds only `notepad.exe` / `RichEditD2DPT`, using the same bounded, addressed WM_PASTE contract. WM_GETTEXT text and expected inserted text are normalized to single CR paragraph characters for RichEdit's UTF-16 selection coordinates. The control kind is part of identity matching and post-paste verification. The 16,000-character snapshot limit keeps packed EM_GETSEL offsets below 64K. No cross-process WM_USER pointer messages, UIA SetValue, guessed screen coordinates or selection-replacement reuse are involved. UIA safety, process/window/control/runtime identity, text/selection revalidation, modifier release and clipboard guards remain required. Other RichEdit and browser controls stay Copy-only. This implementation still needs actual Notepad paste/restoration/undo acceptance.

The voice overlay remains nonactivating during capture and processing. After the controller ends the native session, review/completed/cancelled/error state enables focus eligibility for normal Windows Copy/Close button activation. It never calls focus or activating show; hide clears eligibility before the next session. Synthetic Electron tests check both states and Close from the unsupported-target result. A physical mouse reproduction was unavailable because the desktop-control native pipe could not connect; the focus change is a corrective measure, not proof of that report's root cause.

## Stage 10.5E.2: independent voice output language

The pipeline is bounded in-memory audio → original transcript → optional combined language/style writing request → final validation → existing guarded insertion or explicit Copy. `voice.language` remains the spoken hint, while `voice.output` remains the final preference. Shared catalogs in `voice-languages.ts` and `VoiceLanguageFields` keep settings and the drawer consistent. Existing values survive additive schema parsing; absent values default to auto/preserve. Reset changes only these two fields. No settings/protocol version bump, dependency or new IPC channel.

Auto and mixed omit the transcription language parameter; other offered choices send supported ISO-639-1 hints. Output is never used as a recognition hint. OpenAI/Groq transcription endpoints, model validation, encrypted keys and independent writing routing remain unchanged. No translation endpoint or silent provider fallback was added.

Original + preserve bypasses writing AI exactly, including transcripts above the writing limit. Original + explicit output uses `voiceTransform: original`, removes style preferences except dictionary and requests minimal conversion. Detected Hindi Devanagari ↔ Roman Hindi can use the existing transliteration direction; English/Urdu and other sources use translation. Other modes combine style and conversion in one request. Explicit output rules override custom/style language requests; Original retains source wording as far as conversion permits. Prompts prohibit invented facts and preserve protected source tokens; this is not a semantic accuracy guarantee.

AIService applies voice-aware ScriptGuard before caching, retries a failed language check once, and leaves warnings uncached. VoiceSession rejects warnings/empty/known-invalid results again before returning text to PTT. The original remains separately available; beginning a new conversion clears the previous converted result. Manual output/mode/instruction changes clear the displayed result. Prompt version 6 and voice transformation intent separate cache entries alongside existing provider/model/language/style identity. The existing in-memory cache is retained; no transcript/audio logging or disk history was added.

The guard checks source dictionary/technical tokens, URLs, email, code, placeholders and numbers, then checks ordinary prose script. Protected source terms may keep their script. Latin targets reject any unprotected non-Latin letters; Hindi/Urdu and other script targets reject unrelated scripts and clearly untranslated Latin-heavy prose. Roman Hindi/English and supported European languages use conservative lexicon/detection checks. Urdu and Arabic share a script, and short Latin or semantically wrong text may evade detection; unknown protected names may require a dictionary entry. See the stage record for acceptance limits. PTT settings snapshots, cancellation and native target/caret/clipboard safety are unchanged.

## Stage 11: local Windows distribution

The measured default Electron user-data directory is `%APPDATA%\typeease-ai`, containing settings, encrypted secrets and `typeease.db`. This corrects earlier historical path descriptions; this stage does not move or reset the owner's profile. A hidden packaged restart preserved settings and a synthetic history entry in a separate temporary QA profile.

The NSIS x64 installer contains Electron, production ASAR bundles, unpacked window/tray icons, SQL WASM, SQL migrations, a self-contained untrimmed .NET 10 helper and third-party notices. Development helper output stays separate. Packaged helper resolution uses only resources/native/TypeEase.Agent.exe. The distribution verifier checks production hashes, AMD64 executable headers, runtime/dependency presence, development-file exclusions and credential patterns before producing SHA256SUMS.txt.

StartupRegistration reads actual Windows login-item state; only explicit preference changes write registration. Hidden --startup launches preserve tray access. Duplicate startup launches do not raise the window; normal second launches do. Shutdown blocks new work, cancels voice/provider activity, waits for pending native clipboard/replacement writes, stops the helper, then flushes SQLite. A flush failure does not mark shutdown complete.

UpdateService separates state, validation and transport. A packaged policy must specify an approved GitHub owner/repository and publisher; the running executable must already have a trusted publisher signature. Local policy is disabled. Checks/downloads/restart are explicit. Metadata must identify exactly one newer-version TypeEase-AI-Setup executable with positive size and SHA-512. Downloaded bytes and Authenticode publisher/version are verified after download and again before restart. Windows four-part ProductVersion with a zero revision is accepted as the equivalent three-part release version. Busy recording/writing delays restart; failed checks never install. The unsigned build makes no update requests.

The installer is per-user, refuses running app/helper processes, optionally creates a desktop shortcut, and preserves user data. Uninstall removes this app's startup entry and shortcut. These behaviors are implemented and compiler-checked; clean-VM install/upgrade/uninstall and real Windows startup registration still require acceptance. See stages/STAGE-11.md for measured results and exact artifact identity.


## Stage 15C offline capture

Live WebM limits come from `src/shared/capture-policy.ts` with an independently enforced native watchdog. PcmCapture serves generated tests and the extended worklet. It feeds mono 16 kHz frames into bounded 60-second WAV files and validates each batch against a separate Stop cursor. The worklet transfers complete WAV buffers after Stop.

## Stage 15D offline transcription

The live session snapshots transcription preferences at arm. Its bounded WebM request and the WAV adapter share multipart transport and response validation. The separate SegmentJob takes ownership of finalized PCM files after capture detaches, validates the whole batch, and defaults to one worker. Segment identities include the session and sequence. A failed segment leaves a visible gap in review metadata. Only complete assembly may call the shared formatVoice policy once. Results expire in five minutes and have no insertion authority. Tests inject a local transport. Extended overlay IPC carries one validated segment per call followed by an independent Stop cursor.

## Stage 15E dictation recovery

SegmentJob now owns failed WAV files and their integrity hashes for a fixed five-minute review window. RecoveryOverlay uses the same top-frame IPC binding as PttController. The extended controller supports explicit retries of eligible missing segments. Standard recordings support text-only formatting retries. Recovery commands require session and revision. Recovered text stays review-only. See the local [implementation](future/DICTATION-RECOVERY-IMPLEMENTATION.md).

## Voice overlay and session ownership

The voice renderer shows the controller's phase and samples local microphone levels only during capture. Explicit Lock changes the current native hold into a hands-free latch. The controller waits for native acceptance, retains the original session and seal identity, and preserves only the original insertion eligibility after conversion. No renderer-selected shortcut, new stream or insertion grant is involved. Both recording modes use a non-activating pill on the target display. Expanded review can take focus by user action. Standard WebM recording still stops at 120 seconds or 8 MiB.

## Extended dictation

The saved voice.minutes field defaults to 2. A choice of 5, 10 or 15 routes shortcuts and manual Record to the same overlay controller. The native helper derives expiry from the selected limit and revalidates the original editor before delivery. Manual capture requires the focused TypeEase window. A single AudioWorklet feeds bounded mono PCM. The sample budget and independent wall timers bound microphone access. After Stop the main process validates the batch and keeps an eligible target under native observation while scheduling at most two WAV requests at once. Processing deadlines scale with the number of waves. Only an opted-in, complete initial result can enter native delivery. Manual, partial, retried, timed-out or uncertain results require review. See the [stage notes](stages/STAGE-15F.2.md).

## Stage 15G

VoiceKeyWatch waits one poll for physical release evidence. Complete transcripts use a single bounded writing operation when requested. Invalid or oversize output returns to original review. See [verification and remaining checks](future/STAGE-15G.md).

## Stage 15H

A complete first pass can request one guarded insertion. Revalidate hosted editor ancestry and the original content and caret. Check control capacity before clipboard staging and ownership before dispatch. Shortfalls over 500 ms against capped recording time require review. See the local docs/future/SAFE-TEXT-INSERTION-ARCHITECTURE.md.

## Stage 15H.1

VoiceHold dispatches a complete first result to a verified classic Unicode Edit through VoiceTarget.Replace before any clipboard snapshot. Revalidate identity, selection, capacity, style and release, then verify the result after one undoable EM_REPLACESEL. An uncertain result ends dispatch. Modern Notepad retains addressed paste. UIA can recognize a shared static text owner only when the leaf covers the whole focused Edit and the provider identity stays stable through revalidation. See the [local decision record](future/CROSS-APPLICATION-INSERTION.md).

## Stage 15I

[Performance review](stages/STAGE-15I.md). Dashboard and voice remain resident. The writing popup and selection button now create their BrowserWindows on demand and dispose after 60 seconds hidden. Showing cancels eviction. The popup preload subscribes before requesting state. Main validates the sending WebContents and main frame, then replays the latest state. Never tie recording, review or recovery lifetime to the writing window.

Meter updates share one pending animation frame. Extended capture advances to PCM segment boundaries by spans. After synchronous IPC serialization the renderer wipes and drops the sent WAV before awaiting acceptance. Main retains recovery ownership. The native helper disposes the watched parent Process at shutdown. Dashboard totals share a query and reuse the language breakdown. Schema, provider scheduling and editor authority are unchanged.

## Stage 15K.1C: Sign in with ChatGPT (development only)

`src/main/chatgpt/` signs in with OpenAI's published OAuth flow. It is off unless a development copy starts with `TYPEEASE_CHATGPT_SIGN_IN=1`. Installed builds ignore the variable, because OpenAI has not confirmed that this app may offer ChatGPT plan usage to the public. When off, the code is not loaded and no IPC action exists. No writing request uses the account yet.

The system browser does the sign-in. A listener on 127.0.0.1 waits for one answer and closes. The ID token is verified with Node's cryptography and then dropped. Access token, refresh token, account details, client ID and host ID are sealed with `safeStorage` in `chatgpt-account.json`, apart from the API keys in `secrets.json`. The renderer receives a `ChatGptState` without any of them. Renewals run one at a time and are saved before use. A failure never selects another provider.

The code was written from the public documentation. Do not copy from or install OpenAI's DevKit: its licence is noncommercial. To remove the feature, delete the folder, `src/shared/chatgpt.ts`, `ChatGptDevPanel.tsx`, the `CHATGPT_*` channels, their preload block and the few lines in `index.ts`, `ipc.ts` and `AdvancedSection.tsx`.

## Stage 15K.1B

Keyboard use of the popup. It still opens without focus. The second press of the capture shortcut on the same selection calls `PopupController.enterKeyboard`, which starts no request. The helper moves the focus (`window.focus`) between two named windows only. Apply returns the focus to the captured editor first, then `text.replace` runs all its checks. Closing hides the popup after the editor has the focus.

Never call `setFocusable` on the popup while it is visible and inactive: Electron then activates the next window in the stack, often the taskbar. `PopupWindow.setKeyboardFocus` hides the window for that change, and `close()` leaves the popup focusable until it is hidden.

`validateLength` in `shared/popup/types.ts` is the single length rule: one letter to 4,000 characters. `isShortText` (fewer than three words or 12 characters) waits for the user to choose spelling or translation and adds `shortTextRules()` to the prompt.

After eight seconds (`SLOW_REQUEST_MS`) the popup says that it is still working. The timer changes text only. Cancel aborts the request and brings back the last good result. Nothing is sent again without a click.

Texts for users live in `ai/labels.ts`, `processing-route.ts`, `editor-capability.ts` and the provider registry. `tests/unit/readable-interface.test.ts` scans every text of the renderer for internal terms and raw codes.

## Stage 15K.1A

All windows share one Electron session, and a session has one permission handler. `windows/session-permissions.ts` denies everything and keeps a list of microphone grants per WebContents. Only the main window registers one, valid while a recording is armed.

Both recording engines share one recovery contract (`shared/recovery.ts`). VoiceSession owns a standard clip, SegmentJob owns extended segments. The five-minute window starts once. Focus loss stops capture and keeps the clip without a request. Retry and Transcribe need a click, with a confirmation when a charge is possible. Recovered text is for review and Copy only. App policy, password fields, the secure desktop, lock, sleep and Cancel still erase the audio.

The worklet announces Listening after eight consecutive render blocks with the source attached. A clock jump before that restarts the count. A later jump still ends the recording and reports a fixed fault code.

The extended recorder can reuse one suspended AudioContext in the overlay. The worklet module loads once per context. Every attempt still obtains its own stream, source, node, message port and PCM sink. A normal final transfer or an acknowledged active cancellation can retire a running context after track teardown. Faults, initialization cancellation, a new start during retirement, page hide or a 500 ms retirement timeout close the affected context. A suspended context holds no open input. Recovery audio follows its separate five-minute ownership rule. The eight-block start check and post-start clock fault still apply.

With Voice Typing disabled at startup the overlay is deferred. Enabling it creates the overlay before use. The dashboard keeps its window. Unfiltered history counts skip the search join. The usage repository caches an isolated copy of aggregate stats for the local week and invalidates it on write or pruning.

The helper waits for other clipboard readers between staging text and its last target check, then pastes once and reads the result for a bounded time. For its own Alt shortcut it sends one unassigned key while Alt is held, so that the target does not open its menu.

`history:copy` takes an entry id and a field name. Main reads the text and copies it through the helper.
