# Architecture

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

See [ipc-protocol.md](ipc-protocol.md) for the helper protocol and [stages/STAGE-02.md](stages/STAGE-02.md)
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
selection:  { enabled, showButton, hotkeyEnabled, minLength: 2, pause, appRules, knownApps }   // Stages 2–3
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
