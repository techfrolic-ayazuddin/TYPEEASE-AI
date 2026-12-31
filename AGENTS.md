# TypeEase AI: Agent Development Guide

Permanent instructions for every AI coding agent (Codex, Claude, others) working on this repository.
Read this file completely before changing anything. Keep it current when the architecture or stage changes.

## 1. Current stage

Stage 15K.2G separates output language from writing style in local 1.1.2. Preserve the selected language across mode changes. Only original style with Keep original skips writing. Keep OpenRouter voice at one bounded completion, guard the original target and never substitute source speech for a failed translation. The owner approved a narrow exception to 15H.1. Verified modern Notepad can insert a single printable ASCII run with tested English punctuation at a collapsed caret using guarded EM_REPLACESEL. Keep other RichEdit text on guarded paste. For verified UIA editors the owner approved one tagged Windows input batch for eligible short single-line text, after fresh policy, field, focus, caret, content and key checks. Claude split that batch into tagged steps of at most 16 UTF-16 units and checks session, window, focus and field before each one, because a long batch follows focus into another window. The owner approved this. Stop at the first failed step and never resume. Placeholder, empty-line and U+00A0 tolerance applies only after a write. Never send Enter. Verify exact placement. Never switch methods after dispatch. Word plain single-line text uses one claimed Range.InsertAfter at the verified caret, without the clipboard. WebViewIsland may accept another process only for the exact WinUI window chain and the app's own WebView2 child. At the owner's request, a field that cannot be verified is recorded for Copy instead of refused, unless its password status is unknown. Such a session never inserts. The owner confirmed Teams, Word 2010, WhatsApp Desktop and ChatGPT. Further real-app tests need fresh permission. See docs/stages/STAGE-15K.2G.md and docs/future/CLAUDE-TO-CODEX-HANDOVER-15K.2G.md.

Stage 15K.2F continues the local 1.1.2 hotfix. Only complete first-pass Smart dictation in the spoken language may fall back to original delivery. Keep the original target, consent and single-attempt checks. Never retry an uncertain write. See docs/stages/STAGE-15K.2F.md.

Stage 15K.2E is a local 1.1.2 voice hotfix for owner review. Preserve the published 1.1.1 release. Keep one voice root per document and one live overlay. An uncertain write destination may qualify for review only after the helper confirms the app, focused control, ownership and password status. Either Copy-only sample vetoes insertion. See docs/stages/STAGE-15K.2E.md.

Version 1.1.1 is an experimental prerelease. Preserve the production ChatGPT gate, the API-key routes, the installer checksum and the previous release assets. See docs/RELEASE-NOTES-v1.1.1.md for limitations. Keep local acceptance records and backups private.

Stage 15J.2 corrected a bounded worklet timestamp fault. Keep unconfirmed audio out of delivery. One short synthetic hold still failed. See docs/future/STAGE-15J.2.md for the open release gates.

Stage 15J.1 tested the local application and fixed stale Copy dismissal. Preserve the same-session regression and generated-audio checks. Two synthetic starts ended early. Physical voice and editor acceptance remain open. See docs/stages/STAGE-15J.1.md and the local QA dashboard in docs/future. Stop for owner review.

Stage 15K.1C.1 adds the sign-in foundation for ChatGPT in src/main/chatgpt. It stays off in every installed build until OpenAI confirms that this app may use it. Write only from OpenAI's public documentation and never copy or install the DevKit (noncommercial licence). Tokens, codes, the client ID and the host ID never leave the main process and never reach a log. Tests use tests/support/chatgpt-standin.ts. Never open the real sign-in page from an automated test: a real sign-in is done by the owner. A failed ChatGPT connection must never switch to an API key.

Stage 15K.1B covers keyboard use of the popup, short text, slow requests and plain wording. Never call setFocusable on the visible popup while another app is in front. Keep focus moves inside the helper's window.focus rules. New interface text must pass tests/unit/readable-interface.test.ts. Automated checks must not reach the real Windows clipboard, not even for a moment: run ClipboardVaultTests and ReplacementClipboardTests only on a separate window station.

Stage 15I defers the writing popup and selection button. Keep voice preloaded and preserve session and recovery guards. Profile only with isolated synthetic fixtures in tests/performance. Keep private traces out of Git. See docs/stages/STAGE-15I.md. Long-run and physical acceptance remain open. Stop for owner review.

Stage 15H.1 adds clipboard-free delivery for verified classic Unicode Edit only. Keep RichEdit on guarded paste. A browser metadata match alone never proves insertion. Use disposable fixtures and the existing clipboard exclusions. See docs/stages/STAGE-15H.1.md. Stop for owner review.

Stage 15H checks editor scope, capacity and final samples. Use isolated Windows controls and memory clipboard fixtures. See docs/stages/STAGE-15H.md. Stop for owner review.

Stage 15G covers opt-in speech formatting, release and long dictation. Keep generated audio and mock providers in verification. See docs/stages/STAGE-15G.md.

Stage 15F.2 covers Windows nonactivating pointer input and first-pass delivery. Use the matching helper, keep retries review-only and run npm.cmd run voice:check-overlay on Windows with no other test fixtures active. See docs/stages/STAGE-15F.2.md. Stop for owner review.

Stage 15F.1 connects the offline WAV and recovery paths to opt-in extended dictation. Use a matching native helper. Keep the two-minute WebM default. Test extended capture with tests/extended-voice.test.ts, tests/extended-recorder.test.ts and isolated Electron fixtures. Do not use real devices, accounts, clipboard or editor data in automated checks. See docs/stages/STAGE-15F.1.md. Stop here for owner review.

Stage 15D adds offline post-Stop segmented transcription. Run tests/unit/segmented-transcription.test.ts with generated audio and injected transports only. Those fixtures remain offline. Extended sessions use SegmentJob after Stop with no automatic retries. Only the controller can authorize first-pass delivery. See docs/stages/STAGE-15D.md. Stage 15E extends this offline job with five-minute review. Use tests/unit/dictation-recovery.test.ts and tests/audio/recovery-electron.ts with mocks only. Keep recovered results review-only and respect billing confirmation.

Stage 15A audited v1.1.0 Voice Typing on local development/v1.1.1. Keep native target checks independent of any future capture limit changes.

Stage 15B implements local two-minute recording finalization and separate processing deadlines. Pair the updated helper and main process. Never equate capture Stop with physical release or paste permission. See docs/stages/STAGE-15B.md. Physical shortcut acceptance remains pending.

Stage 15C verifies offline continuous mono PCM capture only. Keep live WebM at 120 seconds and 8 MiB. Never forward fixture WAVs to short transcription IPC. See docs/stages/STAGE-15C.md.

Stage 13D.3B updates the public [Codex Evidence Pack](docs/codex-evidence/README.md) with the verified organizer rubric and submission rules. See the [competition compliance report](docs/FINAL-COMPETITION-COMPLIANCE.md) for the eight stages, verification scope and eligibility checks the entrant completes privately.

Stage 13D.2C publishes the reviewed documentation, Evidence Pack and existing Windows x64 installer with owner authorization. See the [public-file inventory](docs/PUBLIC-FILES.json) and [GitHub Releases](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases). The publication safety review passed. Independent Evidence Pack sign-off was unavailable. Older stage instructions below describe their own checkpoints.

Stage 13C records Codex development evidence and verifies the existing unsigned 1.0.0 installer. See [the Evidence Pack](docs/codex-evidence/README.md) and [Stage 13C report](docs/stages/STAGE-13C.md). Physical Voice Typing and installer lifecycle acceptance remain open. Stage 13D.2C records the owner publication authorization for that checkpoint.

Stage 13B.14 separates Copy-only recording from optional insertion-adapter setup. See docs/stages/STAGE-13B.14.md for candidate verification and the single Firefox owner check, and docs/stages/STAGE-13B.14-ADR.md for the Windows input decision. Broad compatibility and physical first-hold acceptance remain open. A TSF prototype requires separate approval.

Stage 13B.13 records the native reason, operation and timing on the same shortcut attempt. The unpacked candidate and owner Firefox capture procedure are in docs/stages/STAGE-13B.13.md. The owner-reported first-hold failure and the earlier cancellation at 371 ms still require physical acceptance. Hold the installer for owner review.

Stage 13B.12 adds bounded focused-editor recovery for a cold UI Automation Pane and same-attempt host and ownership diagnostics. Review docs/stages/STAGE-13B.12.md for measured editor coverage, the unpacked candidate and the owner acceptance procedure. The ChatGPT failure and installed cancellation at 371 ms remain unresolved. Stop for owner review before rebuilding the installer.

Stage 13B.10 recovered the installed first-hold trace. The native helper invalidated attempt 1 during microphone preparation at 371 ms. The exact native veto is pending. An isolated unpacked diagnostic candidate and its PowerShell collector passed verification. See docs/stages/STAGE-13B.10.md for the one-hold owner procedure. The installer was retained. Stop for owner review.

Stage 13B.9 verifies the installed executable, all 403 payload files and the running native helper against the Stage 13B.8 installer. The Teams first-hold operation and root cause await one owner-assisted installed trace. No product code or installer changed. See docs/stages/STAGE-13B.9.md for the exact launch and collection commands and pending physical checks. Stop for owner review.

Stage 13B.8 prepared the current owner-review installer. The owner reproduced the Teams first-hold failure in the Stage 13B.7 unpacked app. See docs/stages/STAGE-13B.8.md for current acceptance, hashes and remaining work. Stage 13C awaits owner review.

At the Stage 13B.7 checkpoint, the background voice shortcut now waits for a configured helper. Opt-in hold diagnostics identify failures before Listening. Fixture-free development startup and isolated unpacked startup passed. The executable path supplied for comparison identifies the unpacked candidate. Physical first-hold acceptance and the installed Teams failure remain open. That checkpoint retained the 13B.6 installer. See docs/stages/STAGE-13B.7.md.

Stage 13B.6 is ready for owner review with PASS WITH WARNINGS. The owner authorized the local Windows x64 installer rebuild and production QA, superseding earlier rebuild restrictions. Build/typechecks, zero-warning lint, 954 Vitest cases and 308 clipboard-free native cases passed; three live-provider cases were skipped and 13 desktop clipboard cases excluded. Isolated development fresh/restart and packaged QA passed. The unsigned 1.0.0 installer was verified in separate staging before replacing the previous local artifact, which remains in an ignored backup. All 403 extracted payload files match the staged production app; fresh profiles have 12 unconfigured providers and no personal content. Production updates remain disabled. Teams and Word physical acceptance, real microphone/clipboard/Undo and clean-VM install/upgrade/uninstall remain pending. Preserve all dirty work. No owner-profile installation, commit, push, publication, deployment or Stage 13C is authorized. See docs/stages/STAGE-13B.6.md for the final results. The entries below retain historical evidence and restrictions applicable at their checkpoints.

Stage 13B.4 is ready for owner review with FAIL for required compatibility: bounded UIA/hosted-editor and Word NativeOM voice adapters, schema 3 focus metadata and an opt-in development transcript fixture are implemented. Existing native Edit/Notepad, policy, clipboard and stale-session guards remain. Vitest: 954 passed, 3 live cases skipped; native: 308 passed, 13 desktop clipboard cases excluded; build/typechecks/lint and both native publishes passed. Before the diagnostic-only follow-up, normal npm development launch/restart loaded the default adapter helper with matching DLL hash and passed isolated overlay Copy QA using a mocked clipboard. Desktop RPC remains unavailable. Repeated owner schema 2 Teams samples expose a read-only Document without a selection or owned document range, so the new adapter remains unreachable. The owner confirms a blinking caret throughout the Teams countdown. Schema 3 now compares three fresh UIA observations with a bounded, ownership-checked MSAA focus chain; it never promotes those observations to insertion eligibility. Four subsequent schema 3 reports captured Terminal and supplied no UIA/MSAA evidence. The updated shared helper adds an explicit --teams diagnostic mode that waits up to 45 seconds for Teams, rechecks its identity, and retains every existing eligibility check. The owner report from this mode reached a writable Chrome Edit with a collapsed selection and verified hosted/native ownership, but editorOwnsDocumentRange=false. The legacy process-mismatch reason was misleading; diagnostic reasons now identify the failed UIA check. Additive rangeEvidence compares bounded enclosing-element relationships and endpoints without changing insertion eligibility. On 9 December the updated report acquired Teams after 13,423 ms but exposed an enabled Chrome Pane with no keyboard focus, focusability or text patterns; rangeEvidence and focusEvidence were not probed. Window stability does not establish composer focus. The diagnostic comparison now also covers this owned Pane case, with per-sample range metadata only for verified writable focused selections. It preserves the initial rejection and all insertion guards. That Pane follow-up was followed by a writable Edit report proving document-owner descendant containment and a same-element selection owner. The production adapter now verifies bounded same-process safe containment before text reads and rechecks it afterward; ancestor/unrelated/protected ranges remain rejected. The shared diagnostic adds editorRangeScopeVerified while preserving the old equality field. Updated isolated npm development fresh/restart checks loaded the matching Release helper and shut down cleanly with voice/detection disabled and no network/startup writes. Actual Teams insertion remains pending. The second report captured Windows Terminal, not Word. The earlier intermittent focus discrepancy and Word NativeOM remain unresolved; actual editor, clipboard and Undo acceptance is pending. Do not mark Teams or Word fixed from synthetic tests. No installer rebuild, commit, push, publication or Stage 13C. Stop for owner review. See docs/stages/STAGE-13B.4.md.

Stage 13B.3 diagnostic/Copy checkpoint: the silent diagnostic is repaired with explicit WinExe pipes and visible bounded failure handling; the owner supplied successful Teams and Word JSON. Teams is a writable Chrome Edit in a verified hosted renderer but has no native adapter (native-focus-process-mismatch). Word exposes a focused Win32 Pane with no text/value patterns or writable evidence (editable-range-unverified). Native compatibility remains unresolved; do not claim safe insertion or relax eligibility on this evidence. Copy now waits for native success, shows Copied and dismisses after 500 ms, with duplicate/stale-session guards and retry on failure. Vitest: 947 passed, three live cases skipped; native: 220 passed, 13 clipboard cases excluded; build/typechecks/lint passed. Actual isolated development overlay QA passed with mocked clipboard; owner clipboard and external editor acceptance were not tested. Preserve all prior dirty work and safety checks. No installer rebuild, commit, push, deployment or Stage 13C. See docs/stages/STAGE-13B.3.md.

Stage 13B.2 is ready for owner review with PASS WITH WARNINGS: actual npm development launch and restart passed with an isolated profile, renderer/preload, helper 0.6.0, persistent synthetic settings, duplicate-instance rejection and graceful shutdown. The dev wrapper uses the pinned Electron package's official lazy installer and clears inherited Node mode only in its child. An explicit metadata-only native probe and disposable browser fixture are available; insertion adapters remain fail-closed. Vitest with TYPEEASE_TEST_BUILD=1: 931 passed, three live cases skipped; native: 220 passed, 13 clipboard tests excluded; typechecks, zero-warning lint, production build and native publish passed. The owner reports the Teams empty-composer insertion fallback; precise metadata is pending. Desktop Computer Use recovery failed with a trusted RPC configuration error; real Teams/Word/Notepad/Chrome/Edge acceptance requires owner assistance. Do not rebuild the installer until the owner confirms corrected behavior. Preserve all earlier dirty work and documentation exceptions. No commit, push, publication, deployment or Stage 13C. Stop for owner review. See docs/stages/STAGE-13B.2.md.

Stage 13B.1 is prepared for owner review with a FAIL verdict: required Teams and Word automatic insertion remains unresolved. Recording eligibility now requires explicit focused writable-range evidence; no insertion adapter was broadened. The app picker uses the themed menu, and terminal voice messages expand within the original display work area. Automated/native and isolated packaged UI results are separate from actual editor acceptance, which was blocked by the unavailable desktop RPC connection before any editor was inspected. No Teams message was sent, owner drafts were not inspected, and no paid requests were made. The unsigned 1.0.0 installer was rebuilt with matching native helper DLLs. Preserve all earlier dirty work and the explicit public documentation allow-list. Do not commit, push, publish, deploy or begin Stage 13C. Stop for owner review. See docs/stages/STAGE-13B.1.md.

The entries below are historical checkpoints, not current-stage authorization. Their local evidence is intentionally excluded from publication.


Stage 12 is implemented for owner review. This supersedes earlier stage stop instructions. Selected-app restriction defaults off and respects locked safety/per-app rules; policy changes invalidate capture/PTT, including queued native work and delayed notifications. Final automated checks: 908 Vitest passed, 3 skipped; 189 native passed, 13 clipboard tests excluded; lint/typechecks/build/publish/distribution verification passed. Unsigned Windows x64 installer 1.0.0 rebuilt; actual isolated packaged UI/hidden restart preserves synthetic settings/history. Production updates remain disabled. Physical editor/mic/clipboard/Undo, clean VM, full capture-to-popup timing and eight-hour stability remain pending. Preserve the entire earlier dirty tree and ignored docs, settings v5/protocol v4. No commit, push, merge, tag, public release, deployment or Stage 13. Never use the owner's microphone, clipboard, documents, startup registration or installer for QA. Results and exact limitations: docs/stages/STAGE-12.md. Stop for owner review.

Stage 11 is implemented for owner review: unsigned per-user Windows x64 NSIS installer 1.0.0 generated and resource-verified; self-contained helper, optional startup registration, graceful shutdown and a fail-closed updater. Final checks: 881 Vitest passed, 3 live cases skipped; 188 native passed with 13 clipboard cases excluded; build/typechecks and zero-warning lint passed. Actual development and packaged windows passed isolated dropdown QA. Packaged fresh launch and hidden restart preserved synthetic settings/history, connected the helper and exited cleanly. OS startup registration is mocked only; clean-VM install/upgrade/uninstall and signing remain pending. Actual default user data is %APPDATA%\typeease-ai (older historical paths below are superseded). Preserve all prior dirty work and settings v5/protocol v4. Production update checks/install stay disabled until the release repository and signing publisher are approved and authenticated. Never install/uninstall over the owner's profile for QA. Baseline and results: docs/stages/STAGE-11.md and ignored docs/evidence/STAGE-11/. No commit, merge, tag, push, release, deployment or Stage 12 work. Stop for owner review.

Stage 10.5E.2 is implemented for owner review: existing voice.language controls recognition hints; voice.output controls the final language/script in both manual and held dictation. Original + preserve returns the exact transcript without writing AI; explicit output uses minimal conversion. Other modes combine conversion/style in one writing pass, with at most one language-corrective retry. Known-invalid output is never inserted; retain original Copy/retry. Shared settings/drawer controls reset only language fields. Keep settings v5 and protocol v4. The owner reports PTT works; live multilingual accuracy, physical Unicode/RTL insertion, clipboard restoration and undo remain unverified. See docs/stages/STAGE-10.5E.2.md for final checks. Preserve prior dirty work and ignored docs. No commit, merge, tag, push or later-stage work; stop for review.

8 December 2026 E.1 follow-up: the owner reported Copy-only voice results in Notepad and an unresponsive overlay Close button. A narrow `notepad.exe` / `RichEditD2DPT` adapter now canonicalizes paragraph marks for UTF-16 caret/text validation; other RichEdit/browser classes remain unsupported. Terminal overlay states allow focus for Copy/Close, while capture/processing remain nonactivating and hide resets focus eligibility. Latest automated checks: 730 Vitest passed, 3 skipped; 184 native passed with 13 clipboard cases excluded; build/typechecks and lint passed. Shared native output rebuilt after the owner exited. Physical Close, Notepad insertion, clipboard restoration and undo still need acceptance; do not describe them as verified. This follow-up supersedes the earlier E.1 standard-Edit-only boundary below. Preserve all dirty work and ignored docs; no commit/push.

Stage 10.5E.1 is implemented for owner review. Native validation now counts toward the hold threshold; active-hold release/invalidation flags are monotonic. Unsupported insertion shows a short Copy explanation. Modifier-only shortcuts and broader editor insertion remain unsupported after investigation. Final Vitest: 729 passed, 3 skipped; native: 173 passed with the same 13 clipboard cases excluded. Build/typechecks and zero-warning lint passed. Isolated and shared native publish passed; isolated production-app launches verified each current DLL, protocol v4/helper 0.6.0 and clean shutdown. Synthetic Electron checks passed at DPR 1.25 and 2. Real keyboard/microphone, editor insertion, clipboard and undo acceptance remain pending. Ctrl+Space is intentionally paused while the TypeEase main window is focused; use the manual Voice typing drawer there. Preserve the Stage C–E dirty tree and ignored docs. See docs/stages/STAGE-10.5E.1.md. No real audio or paid requests without explicit authorization. No commit, merge, tag, push or Stage 11; stop for review.

Stage 10.5E is implemented for owner review: approved two-key registered shortcuts, explicit legacy migration, configurable 200-350 ms hold and active-hold-only pass-through third-key veto. Modifier-only and Windows-key shortcuts are unsupported pending a reliable system-behavior design. The owner authorizes a narrowly scoped keyboard hook for this stage; unrelated input must pass immediately and never be logged. Vitest: 726 passed, 3 skipped; native: 162 passed with 13 clipboard cases excluded. Build and zero-warning lint passed. Isolated and shared native publish passed after PID 31900 exited gracefully. An isolated production-app launch verified the shared helper DLL hash, protocol v4, helper version 0.6.0 and clean child shutdown. Physical keyboard/microphone and real insertion/clipboard/undo remain unverified. See docs/stages/STAGE-10.5E.md. Preserve previous dirty work and ignored docs. No commit or push; stop for review.

Stage 10.5D.1 is implemented for owner review: a deliberate held voice shortcut authorizes a separate background recording session and nonactivating overlay. Preserve the manual drawer and all earlier work. Default new shortcuts to Ctrl+Alt+P without rewriting saved preferences. Automatic insertion is opt-in and restricted to standard Win32 Edit controls whose identity, text, caret and selection can be revalidated. Native session-only configured-key polling and foreground WinEvent monitoring must stop with the session. The overlay has a separate in-memory media partition and trusted preload/IPC boundary. Real microphone, native key/foreground events and external-app insertion/undo remain unverified; shared native publish is blocked by the running helper, while isolated publish passed. No commits or pushes; docs remain ignored. See docs/stages/STAGE-10.5D.1.md. This stage supersedes Stage D's prohibition on shortcut recording. Stop for owner review.

Stage 10.5D is implemented for owner review: explicit microphone recording, OpenAI/Groq cloud transcription, optional existing AIService writing improvement and explicit Copy. Voice is off by default. Automated checks use synthetic audio and mocked HTTP; actual microphone and paid-provider quality remain unverified. Preserve all uncommitted Stage 10.5C work. Voice typing must never use selection replacement for caret insertion, send messages, record automatically or retain audio on disk. Settings and transcription routes are separate from writing routes. See Stage 10.5D (local historical record `STAGE-10.5D.md`) for results and limitations. Stop for owner review without committing or pushing.

Stage 10.5C is implemented and awaiting owner review: viewport-bounded provider menus, dedicated Grok (xAI) support through the existing compatible adapter, and explicit Hindi transliteration directions. See Stage 10.5C (local historical record `STAGE-10.5C.md`) for checks and limitations. Preserve earlier stages and native Apply guards. Stop after this stage; do not commit or push. Transliteration is session-only, excluded from default modes and rewrite variations; its explicit direction controls prompt language, ScriptGuard and cache identity. Native protocol remains v4 and settings remain v5.

Stage 10.5B adds Copy-only Smart Reply, Summarize and Explain, plus explicit hotkey capture of safely accessible read-only selections. See Stage 10.5B (local historical record `STAGE-10.5B.md`) for verification and remaining checks.

Stage 10.5A is implemented on the existing review branch, with interactive Windows checks outstanding. See Stage 10.5A (local historical record `STAGE-10.5A.md`) for custom instructions and explicit writing preferences. Stage 10 is on the review branch. Writing actions, app-specific defaults, themes, database fixes and Apply safeguards are implemented. See Stage 10 (local historical record `STAGE-10.md`) for verification and the outstanding Windows checks. The Stage 9 record (local historical record `STAGE-09.md`) covers the original sql.js and FTS4 implementation.

- Stage 1 (desktop foundation): Electron shell, premium UI, components, settings, tray. Complete.
- Stage 2: C# .NET 10 helper `TypeEase.Agent.exe` supervised by Electron over JSON-RPC 2.0 (stdin/stdout);
  Ctrl+Alt+Space capture (RegisterHotKey); UI Automation with a safe clipboard fallback; developer
  Selection Debug panel. **Owner-approved scope change:** the floating "Improve" button after a mouse
  selection (low-level mouse hook for gestures only + a non-activating button window) was pulled forward
  from Stages 3/4. It only captures; it does not run AI.
- Stage 3: automatic detection hardened (gesture thresholds, 250 ms settle, security filter, duplicate
  filter, window-move / scrollbar / visibility checks), per-app modes (`uia-auto`, `clipboard-auto`,
  `hotkey-only`, `disabled`) with Settings → Apps, pause/resume/disable (tray + settings, persisted),
  Compatibility Lab (Settings → Advanced). Protocol v2.
- Stage 4: the floating assistant popup (non-activating, pre-warmed window next to the selection) with a
  **mock** provider (`MockAIProvider`, deterministic, local): modes, variations, output language, Show
  changes, pin, drag, Copy (helper `clipboard.copy`, protocol v3). Apply is a disabled placeholder.
- Stage 5: `AIService` + `OpenAIProvider` (Responses API, streaming, strict JSON schema, `store: false`),
  local language detection (scripts, Hinglish lexicon, tinyld), script guard with one retry, LRU cache,
  cancellation, 20 s timeout, error mapping, user's API key encrypted with safeStorage, Settings → AI.
  The mock provider stays for tests (`TYPEEASE_AI_PROVIDER=mock` in development).
- Stage 6: **Apply** — the popup's Apply button replaces the captured selection with the result through the
  native helper (`text.replace`, protocol v4). All safety checks and Windows input are in the helper
  (`Replace/TextReplacer.cs`); replacement is clipboard paste or a bounded Unicode-typing fallback, never
  UIA SetValue; the user's clipboard is snapshotted and restored with a sequence-number guard. Apply is
  independent of the AI provider.
- Stage 7: **Multi-provider AI** — a provider registry (`src/main/ai/providers/registry.ts`, the only place
  naming endpoints/model IDs) + 4 protocols: OpenAI Responses (preserved), OpenAI-compatible Chat Completions
  (OpenRouter, Qwen, Z.ai, DeepSeek, Groq, Cerebras, Mistral, Custom), native Gemini, native Anthropic
  Messages. `AIManager` resolves the active provider + model from settings and builds the adapter; `AIService`
  behaviour (cache, timeout, script guard, cancellation, normalized events, Apply) is unchanged. One encrypted
  key **per provider** (`SecretStore`, migrates the Stage 5 single key), model discovery with free/paid/unknown
  classification (only OpenRouter reports pricing), Test connection via the model-list endpoint (no user text),
  and a redesigned Settings → AI. Live-verified with OpenRouter only; the other ten are unit-tested with mocks.
- Stage 9: **History & Analytics** — sql.js (WASM SQLite) database at `%APPDATA%\TypeEase AI\typeease.db`
  persisted with debounced saves; three tables (`history_entries`, `usage_events`, `history_fts` FTS4);
  `HistoryRepository` + `UsageRepository`; privacy gating (keepHistory, retention 7d/30d/90d/forever);
  full History screen (FTS4 search, mode filter, paginated rows, expandable copy/delete); Dashboard real
  stats (totalImprovements, thisWeek, wordsImproved, topLanguage, languageBreakdown bar chart);
  Privacy section updated (retention selector, Clear history with confirmation); SETTINGS_VERSION bumped to 3.
  History OFF → no text stored; usage_events never contain text; all DB ops in main process only.
- Stage 8: **Variations** — six chips (Professional, Friendly, Simple, Polite, Concise, Natural) whose
  instruction replaces the mode's (`prompts/variations.ts`, all providers), generated lazily and kept in a
  per-session cache in `PopupController` (key: text hash + prompt version + provider + model + style + output
  language); "More variations" = two alternatives in one request (`generateAlternatives` on every adapter,
  validated by `parseAlternatives`); Intl.Segmenter word diff; grouped output-language list; per-action batched
  state pushes; 150 ms switch delay; work-area-capped popup height (max 420). Settings → AI redesigned into
  Default provider / Connected / Add a provider / configuration Drawer (`shared/ui/Drawer.tsx`). OpenRouter
  Test connection now validates the key on `GET /key` (its `/models` is public).

Still **not** implemented. Do not add these unless the active stage prompt asks for them:

- Backend proxy, daily usage limits
- Accounts, authentication, subscriptions
- History export, cloud sync

When a later stage starts, update §1 and `docs/stages/` first.

## 2. Preserve completed work

- **Read a file before editing it.** Make the smallest change that solves the task.
- Never recreate the project from a template, reset `package.json`/configs, or delete working features.
- Stage 1 behaviour that must keep working in every later stage:
  - Window: frameless (`titleBarStyle: "hidden"` + `titleBarOverlay`, height 48), default 1100×720,
    minimum 900×600, bounds persisted and restored only when visible on a display.
  - Close hides to tray (setting `general.closeToTray`, default on). Tray: left-click opens; menu has
    **Open TypeEase AI**, **Pause** (disabled placeholder), **Exit** (fully quits).
  - Single instance: a second launch focuses the existing window and exits.
  - Sidebar navigation, all nine Settings sections, Design Preview (dev only), toasts, shortcuts.
- Stage 2 behaviour that must keep working:
  - The helper starts with the app, reconnects within ~2 s after a crash, and never outlives the app.
  - Ctrl+Alt+Space capture; the Improve button after a mouse selection; both never steal focus or
    change the selection in the target app.
  - Password fields never yield text; the clipboard is always restored or left untouched (see
    `docs/ipc-protocol.md`); selected text is never logged, persisted or sent anywhere.
  - `docs/compatibility-matrix.md` lists only verified results.
- Stage 3 behaviour that must keep working:
  - The button appears only for visible, editable, non-password selections of 2–4,000 chars in apps whose
    mode is Auto or Auto + clipboard; never for title-bar/scrollbar drags, moves or repeats within 2 s.
  - Terminals and password managers are locked off; unknown apps never use the clipboard.
  - Pause (15 min / 1 h / until resumed) stops automatic detection but not the shortcut; Disable stops
    both; both survive a restart; timed pauses auto-resume. Tray icon is grey while paused/disabled.
- Stage 4 behaviour that must keep working:
  - Improve click or Ctrl+Alt+Space opens one popup next to the selection (or the mouse-up point) without
    taking focus; the target app keeps its selection and receives typing immediately.
  - The popup never touches the clipboard except Copy (explicit click). No global Escape, no keyboard hook.
  - Outside click (after 300 ms) and leaving the target app close it; Pin keeps it open and marks a stale
    selection; a new capture refreshes it in place and cancels the previous generation.
  - Apply stays disabled ("Available in Stage 6") until Stage 6.
- Stage 5 behaviour that must keep working:
  - Text goes to OpenAI only after Improve / Ctrl+Alt+Space; every request uses `store: false`.
  - The result keeps the input language and script unless the user picks an output language; the script
    guard retries once, then warns ("Language may have changed"). Never loop.
  - The API key exists in plaintext only in main-process memory; on disk only as safeStorage ciphertext in
    `secrets.json`; renderers only see the masked form. No plaintext fallback.
  - Logs never contain selected text, generated text or keys (tests enforce it).
  - `npm test` never calls OpenAI; live tests need `RUN_LIVE_AI_TESTS=1` and `OPENAI_API_KEY`.
- Stage 6 behaviour that must keep working:
  - Apply replaces text only after an explicit click, only through the helper, and only when the target
    window, focused element and selection still match the capture (fail-closed); otherwise it blocks (Copy
    offered) or copies instead. Never UIA SetValue; the target's own Ctrl+Z must undo the replacement.
  - The user's clipboard is always snapshotted before Apply and restored unless they copied during it;
    the temporary replacement text stays out of Win+V history and the cloud clipboard.
  - Selected and generated text never reach logs (Apply logs outcomes and lengths only).
- Stage 8 behaviour that must keep working:
  - Variations and "More variations" go to the ACTIVE provider and model only (never a silent fallback to
    another provider or a paid model); a first chip click sends one request, a repeat click sends none.
  - Only the newest request may update the popup; one user action = one state push (no stale-text flash).
  - The comparison baseline is always the original selection; Copy/Apply use the selected variation.
  - The popup stays 380 px wide and never exceeds the display's work area.
- Do not weaken TypeScript strictness, ESLint rules or tests to make checks pass. Fix the cause.
- Never commit or overwrite `TypeEase AI – Complete Development Plan.pdf` (outside this folder).

## 3. Architecture

Electron + electron-vite + React 18 + strict TypeScript + Tailwind CSS v4, plus a native C# (.NET 10)
helper process. Only the **main process** talks to the helper; renderers never do.

| Process  | Folder                  | Responsibility                                                                 |
| -------- | ----------------------- | ------------------------------------------------------------------------------ |
| Main     | `src/main`              | App lifecycle, windows, tray, single instance, settings, logging, IPC handlers |
| Preload  | `src/preload`           | Narrow typed API on `window.electronAPI` via `contextBridge`                   |
| Renderer | `src/renderer/main`     | React UI: layout, screens, Zustand stores                                      |
| Shared   | `src/shared`            | IPC contract, settings schema, design tokens, UI components                    |
| Native   | `native/TypeEase.Agent` | Windows helper: hotkey, mouse gestures, UI Automation, clipboard fallback      |

Data flow: Renderer → `window.electronAPI.*` → preload → `ipcRenderer.invoke(channel)` → main handler
(sender check + Zod validation) → result. Main → renderer events use `webContents.send`
(e.g. `settings:changed`).

### Folder structure

```
src/
  main/
    index.ts                 entry: single-instance lock, app ready, wiring
    ipc.ts                   ALL ipcMain handlers (trusted-sender check + validation)
    app/                     lifecycle.ts, tray.ts, single-instance.ts, window-state.ts, bounds.ts (pure)
    windows/main-window.ts   BrowserWindow creation, security hardening, dev diagnostics
    utils/                   logging.ts (electron-log), settings.ts (electron-store)
    helper/                  helper-supervisor.ts, rpc-client.ts, protocol.ts, helper-paths.ts (pure)
    selection/               selection-coordinator.ts (single selection service), policy-engine.ts,
                             app-rules.default.ts, detection-controller.ts, and pure helpers:
                             detection-state.ts, helper-config.ts, selection-session.ts, placement.ts
    windows/selection-button-window.ts   non-activating Improve button window
    windows/popup-window.ts  Stage 4 assistant window; windows/positioning.ts (pure placement)
    popup/                   popup-controller.ts (state, generation, session cache, variations, alternatives,
                             dismiss, copy, apply), dismiss-policy.ts (pure)
    ai/                      types.ts (AIProvider), ai-service.ts (cache/timeout/retries/guard), ai-manager.ts
                             (active provider+model, per-provider keys/status/test/discovery), errors.ts
                             (+ aiErrorFromStatus), cache.ts, config/models.ts (OpenAI model IDs + maxOutputTokens),
                             prompts/ (system JSON + plain-text, modes, variations, translate, builder, extractPlainText,
                             alternatives builder/validator),
                             providers/registry.ts (ONLY place naming providers/endpoints/model IDs),
                             providers/{openai-provider, openai-compatible-provider, gemini-adapter,
                             anthropic-adapter, sse, fetch-adapter, transport, mock-provider}.ts,
                             models/discovery.ts (per-protocol /models parsers, free/paid classification)
    language/                scripts.ts, detector.ts, hinglish-lexicon.ts, script-guard.ts (pure, tested)
    storage/                 secret-store.ts (safeStorage), secret-persistence.ts (secrets.json),
                             db.ts (sql.js WASM init, migrations, debounced persist), history-repo.ts,
                             usage-repo.ts, migrations/001_init.sql
    selection/apply-flow.ts  Stage 6: builds text.replace from the stored capture; in-memory Apply usage counts
  preload/main.ts            contextBridge API (imports only channels.ts + types)
  preload/selection-button.ts  button API; MUST NOT import runtime modules (see key facts)
  preload/popup.ts           popup API (`window.typeEasePopup`); same single-file rule
  renderer/
    main/                    index.html, main.tsx, index.css, App.tsx
      components/            Sidebar, TitleBar, StatusIndicator, PageHeader, utils
      hooks/                 useAppBootstrap (load state, shortcuts, reduce-motion)
      layouts/MainLayout.tsx
      screens/               dashboard/, history/, settings/ (+ sections/), design-preview/
      stores/                uiStore (navigation), settingsStore, appStore
      navigation.ts          screens, settings sections, in-app shortcut mapping (pure)
    selection-button/        the Improve pill (own HTML entry)
    popup/                   the Stage 4 assistant UI (PopupApp.tsx, parts.tsx, styles.ts; own HTML entry)
  shared/
    design/tokens.css        design tokens mapped into Tailwind v4 @theme
    settings/settings.ts     Zod settings schema, defaults, update schema, pure update logic
    types/channels.ts        IPC channel names (no runtime deps, safe for preload)
    types/ipc.ts             ElectronAPI interface, payload schemas, shared types
    types/helper.ts          helper payload schemas (Zod) shared by main and renderer
    popup/                   PopupState, strict PopupAction schema, pure reducer, Intl.Segmenter word diff
    ai/types.ts              modes, variations, languages
    ui/                      Button, Card, Badge, Chip, Toggle, Skeleton, Toast, Input, Kbd, Drawer,
                             SegmentedControl, EmptyState, BrandMark, cn
resources/                   runtime icons (window + tray, @1.5x/@2x), imported with ?asset
build/                       electron-builder resources (icon.ico, icon.png)
scripts/generate-icons.mjs   regenerates all icons (npm run icons)
native/TypeEase.Agent/       C# solution: src/TypeEase.Agent (helper), tests/TypeEase.Agent.Tests (xUnit)
resources/native/            published helper (build output, git-ignored)
scripts/ensure-native.mjs    builds the helper before `npm run dev` when sources changed
tests/unit/                  Vitest unit tests
docs/                        architecture.md, ipc-protocol.md (helper v4), compatibility-matrix.md, stages/STAGE-XX.md
```

### Key facts (learned the hard way)

- The renderer Vite root is `src/renderer`, so the dev page is served at **`/main/index.html`**, not `/`.
  `main-window.ts` builds that URL from `ELECTRON_RENDERER_URL`. Loading `/` gives a 404 and an empty DOM.
- `index.html` holds the strict production CSP. In `npm run dev` only, the `typeease:dev-csp` plugin in
  `electron.vite.config.ts` allows the React Refresh inline preamble and HMR websockets.
- Tailwind v4 scans from the Vite root; `src/renderer/main/index.css` adds `@source "../../shared"` so
  shared components get their classes. Keep it when moving files.
- electron-store instances are created **lazily** so `app.setPath("userData")` overrides apply.
- Icons use `import path from "../../../resources/x.png?asset"` (types from `electron-vite/node`).
- **Sandboxed preloads must be single files.** Two preloads importing the same runtime module make Rollup
  emit a shared chunk that sandboxed preloads cannot load: the app goes blank. The button preload uses
  string literals for its channels; `tests/unit/ipc-contract.test.ts` enforces it.
- `dotnet publish` must use a **relative** `PublishDir`: MSBuild's publish transform breaks on paths
  containing an apostrophe. `scripts/ensure-native.mjs` handles this.
- Clipboard restore keeps only the **original** member of each synthesis family (BITMAP/DIB/DIBV5, text,
  metafile); restoring synthesised copies corrupted images (3-pixel shift). Covered by xUnit tests.
- UI Automation runs only on the helper's MTA worker with a timeout; never on the message loop or in a hook.
- The mouse hook runs on its own thread; probes run on the capture worker after a 250 ms settle.
- Hit-testing must happen in the target window's coordinate space (`PhysicalToLogicalPointForPerMonitorDPI`)
  and cannot detect window moves after the fact; moves are detected by comparing the window rectangle
  recorded at mouse-down. A selection with no visible rectangle is never offered.
- The tray menu is drawn by Electron (not a Win32 #32768 menu); UI Automation cannot see its items.
- Per-app rules: edit `app-rules.default.ts` (Electron) and, for security blocks, also
  `SecurityFilter.cs` (helper). Never mark an app as working in the matrix without testing it.
- The button window must re-apply its bounds after `showInactive()` (first-show viewport bug).
- `SelectionButtonWindow.hide()` clears `busy`: the coordinator hides the button after a capture (the
  popup takes over); a stale `busy` made `showFor()` refuse every later selection.
- The popup is a pure view: all popup state lives in `PopupController` (main) and `shared/popup/state.ts`.
  The renderer only sends validated `PopupAction`s. The popup window is created hidden at startup and never
  recreated; it is normally `focusable: false`. Stage 10.5A temporarily enables focus for instruction entry after permanently invalidating Apply for that capture. Back/Generate restore non-focusable behavior; a new capture is required for Apply.
- The popup window = card + transparent insets (`POPUP_INSETS`) for the shadow. Positions are computed in
  physical pixels (`windows/positioning.ts`) and converted with `screen.screenToDipRect`.
- `AIProvider.generate()` must honour its `AbortSignal` (throw `GenerationCancelledError`); the controller
  aborts on every mode/variation/language change, new selection and close.
- Development-only test hook: a selection containing `#mockerror` makes the mock provider fail.
- Development/E2E only: `TYPEEASE_AI_PROVIDER=mock` uses the mock provider; `TYPEEASE_OPENAI_BASE_URL` points
  the SDK at a Responses-API-compatible test server. Both are ignored in packaged builds.
- The OpenAI client uses Electron `net.fetch` (system proxy), `maxRetries: 0` (AIService retries once itself).
- Model IDs come from the official model pages, not the SDK's type list (it still lists deprecated models).
  Check developers.openai.com before changing `config/models.ts`.
- Streaming JSON: only the `text` field is shown, parsed with partial-json; never display raw JSON.
  Schema property order (detectedLanguage, script, text) lets the badge update before the text arrives.
- A cancellation can arrive before a provider subscribes to the signal: always check `signal.aborted`.
- Stage 6: all text replacement and Windows input live in the native helper (`Replace/`). Electron never
  simulates Ctrl+V/Ctrl+C or writes the clipboard for Apply; the renderer's `apply` action carries no data.
  `GetClipboardSequenceNumber` only advances when the clipboard is CLOSED, so read it after the session ends.
  Use normal paste/typing, never UIA `ValuePattern.SetValue`, so the target keeps its undo history.
- Stage 7: the active provider + model come from settings (`ai.activeProvider`, `ai.models`, `ai.config`),
  resolved by `AIManager`. The registry (`providers/registry.ts`) is the single source for endpoints, auth
  style, curated model IDs and capabilities — edit nothing else when adding/renaming a provider. Model IDs are
  volatile: prefer live `GET /models` discovery + manual entry; the curated list is a fallback and never carries
  invented prices (only OpenRouter reports pricing, so only its models get free/paid; the rest are "unknown").
- Non-OpenAI adapters request **plain text** (open models rarely honour strict JSON schemas) and take the
  language badge from on-device detection; the script guard still validates. Gemini and Anthropic use their own
  request bodies and SSE event types, not the OpenAI shim. Keys are stored per provider id in `secrets.json`
  under `keys.{providerId}`; the renderer only ever receives the masked form.
- Custom/remote base URLs are validated in `providers/transport.ts` (`validateBaseURL`): https only, except
  `http://localhost`/`127.0.0.1` when `allowLocalHttp` (development). Connection tests and discovery list models
  only — they never send the user's selected text.
- The auth block in `AIService` is **per provider**, keyed by the active provider id (`activeProviderId`
  option), NOT by the adapter id (`OpenAICompatibleProvider.id` is the constant `"openai-compatible"`, shared by
  8 providers). A 401 on one provider must never block another; a success or a `key-changed`/successful test for
  a provider lifts only its own block. The cache key and the "AI request" logs also use the active provider id.
  User-facing error copy is provider-aware via `resolveAiErrorCopy(kind, providerName)` (`shared/ai/errors.ts`,
  `{provider}` placeholder) — never hardcode a brand like "OpenAI" in `AI_ERROR_COPY`.
- Stage 8: the popup's session cache lives in `PopupController` (not in AIService) and is keyed by
  `env.activeRoute()` (provider id + model id) at request time; it is dropped with the session. Switches
  (mode/variation/language) wait `SWITCH_START_DELAY_MS` before sending; the initial open does not.
  `handleAction` runs inside `batch()` so several reducer events produce one `view.send`.
- "More variations": each protocol uses its native structured mechanism (OpenAI json_schema, Gemini
  responseSchema, Anthropic forced tool call, Chat `json_object` only where the registry says `jsonMode`, with a
  retry without it on 400), and EVERY answer still goes through `parseAlternatives`; never display unvalidated
  model JSON.
- OpenRouter's `GET /models` is public (200 for any key). Never treat a model-list success as proof that a key
  works for a provider whose list is public: use the registry's `keyCheckPath` (OpenRouter: `GET /key`).
- Custom-provider extra headers are stored unencrypted, so `parseCustomHeaders` refuses credential-like and
  reserved names; keys only ever go in the encrypted API-key field.
- The word diff (`shared/popup/diff.ts`) depends on `Intl.Segmenter` (present in Electron and Node); keep the
  regex fallback for environments without it.
- Dev-only: `TYPEEASE_AI_PROVIDER=compatible` pre-selects the "custom" provider (seeded from
  `TYPEEASE_OPENAI_BASE_URL` + `TYPEEASE_AI_MODEL`); `=mock` uses the mock provider. Packaged builds default to
  OpenAI (Responses API). Live AI was verified end-to-end with the user's own OpenRouter key.
- Hosted content (new Teams `ms-teams.exe`, likely other WebView2/CEF apps): the focused element belongs to a
  renderer process (`msedgewebview2.exe`) whose window is a child of the app's top-level window. The UIA read
  accepts that focus only via `Apps/HostedContent.cs` (renderer owns a window inside the target window and is not
  a blocked process); any other cross-process focus is still `FocusMismatch`. Rules use the foreground process.
- Stage 9: **sql.js** (WASM SQLite) is used instead of better-sqlite3 because no Python is available for
  node-gyp, and no Electron 31 (ABI 125) prebuilt exists for better-sqlite3. The WASM binary lives in
  `node_modules/sql.js/dist/sql-wasm.wasm`; packaged builds copy it via `extraResources` in
  `electron-builder.yml`. The database is fully in-memory; a debounced (500 ms) flush writes to
  `typeease.db` atomically (`.tmp` rename). All DB operations are synchronous after WASM init.
- Stage 9: FTS4 is used for full-text search. The sql.js standard WASM build includes FTS4 but NOT FTS5
  (FTS5 requires a custom compile with `SQLITE_ENABLE_FTS5`). Switching to FTS5 requires rebuilding WASM.
- Stage 9: `PRAGMA user_version` is managed by `runMigrations()` in `db.ts`, not by the SQL file itself.
- Stage 9: `keepHistory` gates text storage only. `usage_events` is always populated regardless; it
  never holds original or improved text. When history is OFF the renderer sees empty recent activity.
- Stage 9: SETTINGS_VERSION is 3. Settings that add `privacy.historyRetention` reset on version mismatch.
- Dev only: `TYPEEASE_USER_DATA_DIR=<dir>` runs an isolated profile (own settings, logs and
  single-instance lock; tray tooltip shows "(test profile)"). Useful for E2E/manual testing.

## 4. Security rules (non-negotiable)

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`. Never change.
- Renderer code never imports `electron`, Node built-ins, or `ipcRenderer`. Only `window.electronAPI`.
- Preload exposes explicit methods only. Never expose raw `ipcRenderer`, `send(channel)` passthroughs,
  filesystem, shell or process APIs.
- Every IPC handler is registered through `handle()` in `src/main/ipc.ts`, which rejects calls that are
  not from the main window's top frame and trusted origin. Validate every renderer payload with Zod
  (`.strict()` objects, discriminated unions, bounded strings) before acting.
- New channel? Add it to `src/shared/types/channels.ts`, the type to `ElectronAPI` in `ipc.ts`, the
  method to the preload, the handler in `src/main/ipc.ts`, and a test.
- CSP stays strict (`script-src 'self'`, `connect-src 'self'`, no remote fonts/scripts). Bundle assets.
- New windows are denied, foreign navigation is blocked, webviews and permission requests are denied.
- Never log user-authored text, secrets, or API keys. Renderer logs go through `log.write` with
  bounded, primitive metadata.
- Secrets (the OpenAI key, future tokens) use Electron `safeStorage` via `SecretStore`, stored in
  `secrets.json`, never `settings.json`; IPC returns only masked values. Selected text is sent only to the
  configured AI provider after an explicit user action.
- Global input: only `RegisterHotKey` (Ctrl+Alt+Space) and the `WH_MOUSE_LL` hook, which observes button
  events and coordinates only. **No keyboard hooks.** Hook procedures must only record state and return.
- Native helper: stdout is JSON-RPC only; validate every incoming message (helper: `ParamsReader`,
  main: Zod schemas in `src/main/helper/protocol.ts` / `src/shared/types/helper.ts`). Selected or
  clipboard text never goes to logs, settings, files, telemetry or `log` notifications.
- Selected text reaches a renderer only in development builds (Selection Debug). In packaged builds it
  stays in the main process memory until a later stage defines its use.
- Password fields: never read, never copied. When UI Automation cannot prove a control is safe, fail closed.
- Clipboard fallback: snapshot first, require a sequence-number change, restore only if unchanged since
  our copy, only for allow-listed apps. Never return clipboard content that was already there.
- The only deliberate clipboard write is the popup's Copy (helper `clipboard.copy`), on an explicit click.

## 5. UI / UX rules ("Quiet Premium")

- Dark-first, restrained, Raycast / Linear / Fluent inspired. No neon, heavy gradients or decoration.
- **Use tokens, never raw colors.** Utilities come from `src/shared/design/tokens.css`:
  `bg-bg`, `bg-surface-1/2/3`, `text-fg`, `text-fg-muted`, `text-fg-subtle`, `bg-accent`,
  `bg-accent-soft`, `text-accent-fg`, `text-success|warning|danger`, `border-line-subtle|line|line-strong`,
  `bg-overlay` (hover). Type scale: `text-display|title|heading|body|small|label|caption|metric`.
  Default Tailwind color palette is intentionally disabled.
- Fonts: Inter Variable (Latin), Noto Sans Devanagari Variable (Hindi), Segoe UI Variable fallback,
  bundled through `@fontsource-variable/*`. Use `lang="hi"` on Hindi text.
- Build from `src/shared/ui` components. Add new primitives there (with a Design Preview example)
  instead of one-off styles in screens.
- Spacing: 4px grid. Cards `rounded-xl`, controls `rounded-md`/`rounded-lg`, page padding `px-8`,
  content max width 1040px. Sidebar 232px (64px collapsed). Title bar 48px.
- Every interactive element needs hover, `focus-visible` ring (accent), disabled state and an accessible
  name. Icon-only buttons use `IconButton` (required `label`).
- Motion: 150–220ms ease-out (`animate-rise-in`, `animate-fade-in`). Respect the Reduce motion setting
  (`.reduce-motion`) and `prefers-reduced-motion`.
- Honest content: real zero values and empty states. Never fake activity, statistics or availability.
  Mark upcoming features with "Soon"/"Planned" badges and disabled controls.

## 6. Coding standards

- TypeScript strict (+ `noUnusedLocals/Parameters`). No `any`; validate unknown input with Zod.
- Functional React components and hooks; Zustand selectors (`useStore((s) => s.x)`), not whole-store reads.
- Keep pure logic (bounds, settings updates, shortcut mapping) in side-effect-free modules with tests.
- Prettier (`.prettierrc.json`, width 110) and ESLint (`.eslintrc.cjs`, zero warnings) must pass.
- File header comment stating the module's purpose. Comments explain _why_, not _what_.

## 7. Commands

```sh
npm install          # dependencies
npm run dev          # Electron + Vite dev server (HMR); F12 toggles DevTools in dev
npm run build        # typecheck + production bundle into out/
npm run typecheck    # tsc for main/preload (tsconfig.node.json) and renderer (tsconfig.web.json)
npm run lint         # ESLint, zero warnings allowed
npm test             # Vitest unit tests
npm run format       # Prettier write
npm run icons        # regenerate resources/ and build/ icons
npm run native:build # dotnet publish TypeEase.Agent → resources/native (auto before npm run dev)
npm run native:test  # dotnet test (xUnit)
npm run test:all     # Vitest + xUnit
dotnet build native/TypeEase.Agent/TypeEase.Agent.sln
dotnet test  native/TypeEase.Agent/TypeEase.Agent.sln
npm run dist         # build + electron-builder Windows installer (release/)
```

Run `build`, `lint`, `typecheck`, `test` and `native:test` before finishing any task. For UI changes, launch
`npm run dev` and verify the real window (not just the build). Manual Windows checks: navigation,
resize to minimum, close → tray, tray left-click/Open restores, tray Exit quits, second launch focuses.

## 8. Stage handoff

At the end of every stage update `README.md`, `docs/architecture.md`, this file (§1, and other
sections if changed) and add `docs/stages/STAGE-XX.md` describing scope, what was built, verification
results and known issues. Future stages must extend this architecture, not replace it.

## Stage 10 review branch

See the Stage 10 verification record (local historical record `STAGE-10.md`) for test counts and open Windows checks. Keep global and per-executable writing defaults separate from selection detection rules. Capture adds the foreground PID and optional UIA runtime ID. Apply owns clipboard staging and restoration in the helper. A failed Apply offers an explicit Copy Instead action.

Production builds ship SQL migrations beside the main bundle. Keep sql.js external in the main build and the WASM resource available at runtime. Test with a fresh temporary profile. Run `npm run lint`, `npm run build` (includes both type checks), `npm run native:build`, and the full Vitest suite. Set `TYPEEASE_TEST_BUILD=1` after building to exercise emitted migration assets. The native ClipboardVaultTests and ReplacementClipboardTests access the station clipboard.

For desktop QA, run the clipboard-excluding native filter directly in PowerShell. Passing it through npm.cmd can split it at the ampersand and execute desktop clipboard tests. The final Windows QA record in docs/stages/STAGE-10.md describes the incident and remaining interactive checks.

    dotnet test native/TypeEase.Agent/TypeEase.Agent.sln --filter 'FullyQualifiedName!~ClipboardVaultTests&FullyQualifiedName!~ReplacementClipboardTests'

## Stage 10.5B review branch

Stage 10.5B invariants: `smart-reply`, `summarize` and `explain` require validated action-specific subtypes and cannot be saved as initial writing defaults. They are Copy-only in the view and controller, even for editable captures. Read-only capture is explicit hotkey UIA only; automatic probes and replacement keep rejecting read-only targets. A captured read-only selection opens `choose-action` and makes no AI request until a subtype is chosen. Never use clipboard fallback for a known read-only target. Never simulate Enter/Send, find compose fields or activate another app for these actions. Custom Reply reuses focus invalidation before editor focus. Content-action/read-only copy records have `storeText: false` and empty source/result; main history wiring also enforces this. Both caches distinguish subtypes. Keep the global 4,000-character input limit and existing model token caps.

## Stage 10.5A review branch

Settings schema version 5 adds explicit `writingStyle` preferences, disabled by default. Normalize older settings additively; never reset unrelated sections. Custom Instructions uses session-bound validated actions and a 2,000-character limit. The editor deliberately invalidates Apply before enabling focus. Never reactivate the target automatically. Results remain Copy-only until recapture. Personal language is an offered explicit popup choice, never automatic translation. Both cache layers include instruction and enabled preference identity. No learning from history, clipboard or private messages. See docs/stages/STAGE-10.5A.md for verification and limitations.

## Stage 12 handoff invariants

Settings v5 adds `apps.restrictToSelected=false` and `apps.selectedApps=[]`. Accept only normalized
executable basenames, at most 100 entries. Restriction precedes app overrides; neither selected apps nor
manual rules can bypass locked safety rules. Empty restricted lists deny all external targets. Main
invalidates captures, popup and PTT before helper reconfiguration; PTT awaits configuration before begin.
Native queued hotkey/probe work is generation-bound. Selection timestamps describe capture start;
main rejects old hotkey notifications after policy invalidation, including remove/re-add races.
Manual Voice typing stays independent. Keep native replacement and voice insertion identity checks.

Use Node 22.12+ for the upgraded Vite/Vitest stack; current checked environment is Node 22.23.2.
Do not disable Electron sandboxing to bypass host ACL failures. Packaged QA uses temporary profiles,
disabled detection/microphone, blocked network/startup writes and a separate package copy. Never run
the 13 clipboard-dependent tests on the owner's clipboard. Use the direct PowerShell exclusion above.
The process-tree sampler covers Electron metrics PIDs plus the native helper; a short smoke run is
not an eight-hour pass. See Stage 12 for remaining physical/VM checks. Stop after Stage 12 owner review;
no commit, push, tag, release, deployment or Stage 13 publication is authorized by this stage.
