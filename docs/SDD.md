# TypeEase AI

## Software Design Document (SDD)

**Version 1.0.0**

**Write Anywhere. Improve Everywhere.**

This document describes the Stage 13B.15 owner-review release. Verification claims identify the check and its scope. Source references at the end point to the code and stage records. The editable diagram sources and SVG exports are in [diagrams](diagrams/README.md).

## Contents

1. [Executive summary](#1-executive-summary)
2. [Product overview](#2-product-overview)
3. [Functional requirements](#3-functional-requirements)
4. [Nonfunctional requirements](#4-nonfunctional-requirements)
5. [High-level system architecture](#5-high-level-system-architecture)
6. [Component architecture](#6-component-architecture)
7. [Data flow architecture](#7-data-flow-architecture)
8. [User journey and workflow](#8-user-journey-and-workflow)
9. [Sequence diagrams](#9-sequence-diagrams)
10. [AI provider architecture](#10-ai-provider-architecture)
11. [Language processing architecture](#11-language-processing-architecture)
12. [Native Windows integration](#12-native-windows-integration)
13. [Voice typing architecture](#13-voice-typing-architecture)
14. [Database and storage design](#14-database-and-storage-design)
15. [Security and privacy architecture](#15-security-and-privacy-architecture)
16. [User interface architecture](#16-user-interface-architecture)
17. [Windows distribution architecture](#17-windows-distribution-architecture)
18. [Testing and quality assurance](#18-testing-and-quality-assurance)
19. [Performance and engineering decisions](#19-performance-and-engineering-decisions)
20. [Compatibility and known limitations](#20-compatibility-and-known-limitations)
21. [Project structure](#21-project-structure)
22. [Future improvements](#22-future-improvements)
23. [Conclusion](#23-conclusion)

## 1. Executive summary

TypeEase AI is a Windows desktop writing assistant. A person selects text in a supported Windows control, invokes the assistant with a contextual button or shortcut, reviews a streamed result, then chooses Apply or Copy. This removes some switching between the editor and a separate writing tool. Apply is guarded by a fresh target and selection check; if that check fails, the result remains available to copy.

The app supports rewrite modes, explicit translation and Hindi transliteration. It also offers manual voice typing and an opt-in held shortcut for background dictation. Speech recognition uses a separately configured OpenAI or Groq transcription route. The transcript may then be converted to a preferred output language or improved by the configured writing provider. Cloud requests send selected text or audio to the chosen provider; this is not an offline writing or speech system.

The design goals are explicit activation, a narrow trust boundary, preservation of the target app's text and clipboard, predictable language behavior, and local control of history. The release candidate is version 1.0.0. Its installer is unsigned, production updates are disabled, and several physical Windows acceptance checks remain open.

## 2. Product overview

The intended user writes in Windows applications and wants short rewrites, grammar help, translation, or dictated text without manually moving content between windows. Typical use includes improving a draft sentence, changing tone, preparing a reply, summarizing selected content, and dictating into a supported editable control.

The app has four layers: a C# helper for Windows selection and input, an Electron main process for policy and services, isolated React renderers for the interface, and provider HTTP APIs for writing or transcription. Settings and history stay in the user's local application data folder. Provider credentials are encrypted through Windows-backed Electron `safeStorage` before persistence.

| Capability | Current status |
| --- | --- |
| Writing popup, modes, variations, translation and Hindi transliteration | Implemented; deterministic and selected historical physical checks |
| Smart Reply, Summarize, Explain | Implemented as Copy-only actions |
| Manual voice and held Push-to-Talk | Implemented; synthetic checks; live microphone and speech quality pending |
| Direct voice insertion | Guarded Win32 Edit/Notepad, UIA/hosted-editor and Word NativeOM adapters implemented; Teams/Word and other physical acceptance pending |
| History, dashboard, settings, per-app rules, selected-app restriction | Implemented; automated and packaged synthetic checks |
| Local Windows x64 installer | Built and inspected; clean-VM lifecycle pending |
| Production auto-update | Verification path implemented but disabled by policy |

## 3. Functional requirements

### Writing actions

The popup's primary actions are **Improve**, **Fix Grammar**, **Professional**, and **Friendly**. Its More actions menu adds **Simplify**, **Shorten**, **Rewrite**, **Expand**, and **Change Tone**. Change Tone offers Polite, Confident, Apologetic, Persuasive, and Concise. Variation chips offer Professional, Friendly, Simple, Polite, Concise, and Natural; More requests two alternatives from the active provider and model. A change view compares the selected result with the original. The selected output language can explicitly request translation; the default preserves the detected language and script. The user reviews a result before Apply or Copy.

### Advanced actions and preferences

Custom AI Instructions are an explicit writing action. Personal Writing Style and Personal Dictionary are saved preferences that shape prompts; they do not train a model. Smart Reply, Summarize, and Explain transform selected content into new material and are **Copy-only**. Explicit read-only selection capture is supported where the helper can safely read text; it never authorizes replacement. Hindi transliteration has two explicit directions: Roman Hindi to Devanagari and Devanagari to Roman Hindi. It is session-only, outside default writing modes and variation chips. Output language selection provides translation separately from transliteration.

### Voice

Manual Voice typing opens a drawer in the main window and records only after an explicit user action. Push-to-Talk starts from an approved held two-key shortcut when voice is enabled and the target passes policy checks. A floating overlay reports listening, processing, review, completion, cancellation, or error. The user can choose spoken-language hint, preferred output language, transcription provider/model, and optional writing mode. Original Transcript with Preserve returns the recognized text unchanged; explicit output conversion may use the selected writing provider. Automatic insertion is opt-in and still requires a supported, revalidated target. Otherwise the result is offered for Copy. No feature sends a message or presses Enter on the user's behalf.

### Application controls

Settings cover writing provider and model selection, per-app default writing mode, auto/clipboard/shortcut/off capture rules, selected-app restriction, history retention, theme, startup registration, and voice shortcut. The Dashboard reads usage statistics; History supports search, filters, copy, and delete. The tray reopens the app, offers detection controls and Voice typing, and exits. Close-to-tray is the default. An assisted per-user NSIS installer is built for Windows x64. The update UI is disabled in this unsigned build.

## 4. Nonfunctional requirements

| Area | Implemented design and evidence boundary |
| --- | --- |
| Security | Sandboxed, context-isolated renderers; narrow preload bridges; validated trusted-sender IPC; native target checks; encrypted key persistence. No independent security audit is claimed. |
| Privacy | No selected/generated text in logs; history text stored only when enabled; usage rows contain metadata; cloud writing and speech providers receive content when invoked. |
| Reliability | Cancellation, stale-session rejection, supervised helper restart, guarded Apply, pending-write drain and database flush on exit. Physical failure recovery remains partly untested. |
| Performance | Stage 12 measured warm popup IPC/render p95 of 33.71-34.28 ms, short idle CPU average 0.10959%, and a 35.2 ms 10,000-row history query. These are scoped measurements, not full workflow latency or long-run stability. |
| Accessibility | Labeled UI states, keyboard menu behavior, reduced-motion support and synthetic scale checks exist. Physical Narrator and full-interface contrast review remain pending. |
| Maintainability | Shared Zod contracts, provider adapters, source-separated main/preload/renderers, TypeScript and native tests, one SQL migration. |
| Compatibility | Windows x64 package and historical checks in specific controls. Unsupported or unknown editors fall back to Copy or reject capture. |
| Data integrity | Transactional SQL migration, debounced export to a temporary file then rename, backup before replacing a corrupt database, retention and explicit delete. |

The full capture-trigger-to-visible-popup p95 target of 400 ms and eight-hour memory growth target under 30 MB remain unmeasured acceptance targets. They are not inferred from the short tests.

## 5. High-level system architecture

![System architecture](diagrams/system-architecture.svg)

The native helper receives foreground, selection, hotkey and voice-target information from Windows, then sends structured JSON-RPC notifications to Electron main through supervised standard streams. Electron main owns policy, windows, AI requests, voice sessions, settings, secrets and SQLite. Renderers call only typed preload APIs. The popup displays writing output; the voice overlay records and displays held-session state. Provider traffic crosses the device-to-cloud boundary only after an explicit writing or voice action. The tray and installer/update components are local platform integrations. See [editable source](diagrams/system-architecture.mmd).

## 6. Component architecture

![Component architecture](diagrams/component-architecture.svg)

`src/main/index.ts` wires the lifecycle, selection coordinator, popup controller, AI manager/service, voice runtime and IPC. `src/preload/` defines separate bridges for main, popup, selection button and voice windows. `src/renderer/main/`, `popup/`, `selection-button/` and `voice/` implement React views. `src/shared/` holds settings, AI, voice and IPC contracts. `src/main/selection/` handles policy and capture sessions; `src/main/language/` detects language and checks scripts. `src/main/storage/` owns SQLite repositories and encrypted credentials. `native/TypeEase.Agent/` owns Windows UI Automation, hooks and guarded input. `electron-builder.yml`, `build/` and `scripts/` define distribution. The [diagram source](diagrams/component-architecture.mmd) keeps these boundaries editable.

## 7. Data flow architecture

![Context data flow](diagrams/context-data-flow.svg)

At the context boundary, the user supplies a selection or microphone action. Windows supplies target identity and selected text through the helper. Electron sends the selected text or captured audio to a user-configured provider as needed and returns a result for review. Local stores receive settings, optional history text and usage metadata. Provider data handling is subject to that provider's terms.

![Level 1 data flow](diagrams/level1-data-flow.svg)

For writing, the helper captures and filters text, main policy validates the application, the AI service prepares a prompt and contacts only the active provider/model, and the popup streams and validates the result. Apply rechecks target identity, focus and selection in the helper; Copy uses an explicit clipboard action. History text is gated by the keep-history setting; usage metadata is stored separately. For voice, a renderer captures bounded audio in memory, main routes it to OpenAI or Groq transcription, optionally converts/improves the transcript, validates output, and either requests guarded insertion or offers Copy. Recorder tracks and buffers are stopped and released; the feature does not write a persistent audio file. See [context source](diagrams/context-data-flow.mmd) and [level 1 source](diagrams/level1-data-flow.mmd).

## 8. User journey and workflow

![User journey](diagrams/user-journey.svg)

The local installer offers per-user installation and leaves user data in place on uninstall. A fresh launch opens the main application; the current source does **not** contain a dedicated onboarding wizard. The user configures a writing provider and key in Settings, selects a model, enables desired capture/voice settings, and tries a supported control. Setup or permission errors keep the user in Settings or offer a safe retry.

![Writing workflow](diagrams/writing-workflow.svg)

The writing route is select, capture, validate, generate, review, then Apply or Copy. Capture can fail for protected, excluded, stale or inaccessible targets. A provider error can be retried without altering the source. Apply is blocked when the target changed. Read-only content actions end at Copy.

The 12 requested workflows, each with failure and fallback branches, are stored as separate editable and exported diagrams: [installation](diagrams/workflow-installation.svg), [provider setup](diagrams/workflow-provider-setup.svg), [improvement](diagrams/workflow-improvement.svg), [translation/transliteration](diagrams/workflow-language.svg), [custom instructions](diagrams/workflow-instructions.svg), [Smart Reply](diagrams/workflow-smart-reply.svg), [Summarize/Explain](diagrams/workflow-content.svg), [writing style](diagrams/workflow-style.svg), [manual voice](diagrams/workflow-manual-voice.svg), [Push-to-Talk](diagrams/workflow-ptt.svg), [voice output language](diagrams/workflow-voice-language.svg), and [selected-app restriction](diagrams/workflow-selected-apps.svg). Their `.mmd` files have matching basenames. These flows describe implemented paths; they do not establish physical editor or microphone acceptance.

### Installation and provider setup

![Installation workflow](diagrams/workflow-installation.svg)

![Provider setup workflow](diagrams/workflow-provider-setup.svg)

### Writing and language actions

![Improvement workflow](diagrams/workflow-improvement.svg)

![Language workflow](diagrams/workflow-language.svg)

![Custom instructions workflow](diagrams/workflow-instructions.svg)

![Smart Reply workflow](diagrams/workflow-smart-reply.svg)

![Summarize and Explain workflow](diagrams/workflow-content.svg)

![Personal writing style workflow](diagrams/workflow-style.svg)

### Voice and app policy

![Manual voice workflow](diagrams/workflow-manual-voice.svg)

![Push-to-Talk workflow](diagrams/workflow-ptt.svg)

![Voice output language workflow](diagrams/workflow-voice-language.svg)

![Selected-app restriction workflow](diagrams/workflow-selected-apps.svg)

## 9. Sequence diagrams

The [selected-text Apply sequence](diagrams/selected-text-sequence.svg) shows user invocation, Windows selection, helper capture, main policy, provider streaming, popup review and a second helper-side verification before replacement. A failure ends with Copy or retry. [Editable source](diagrams/selected-text-sequence.mmd).

![Selected-text Apply sequence](diagrams/selected-text-sequence.svg)

The [Push-to-Talk sequence](diagrams/ptt-sequence.svg) shows shortcut hold, policy/target validation, recording on the overlay, release, cloud transcription, optional writing conversion, output validation and guarded insertion or Copy. A short tap or stale target cancels. [Editable source](diagrams/ptt-sequence.mmd).

![Push-to-Talk sequence](diagrams/ptt-sequence.svg)

The [provider setup](diagrams/provider-setup-sequence.svg), [shutdown](diagrams/shutdown-sequence.svg), and [secure update](diagrams/update-sequence.svg) sequences cover trusted IPC, encrypted credential storage and connection testing; cancellation, pending writes, DB flush and helper exit; and release metadata, downloaded bytes/signature and user-approved restart respectively. The update sequence is a **disabled production path** until approved feed and signing policy are configured.

![Provider setup sequence](diagrams/provider-setup-sequence.svg)

![Shutdown sequence](diagrams/shutdown-sequence.svg)

![Disabled secure update sequence](diagrams/update-sequence.svg)

## 10. AI provider architecture

![AI provider architecture](diagrams/ai-provider-architecture.svg)

`PROVIDERS` in `src/main/ai/providers/registry.ts` defines twelve writing choices: OpenAI, OpenRouter, Google AI Studio (Gemini), Anthropic Claude, Alibaba Qwen, Z.ai (GLM), DeepSeek, Groq, Grok (xAI), Cerebras, Mistral, and a custom OpenAI-compatible endpoint. OpenAI uses Responses; Gemini and Anthropic use native adapters; the other named routes use Chat Completions through an OpenAI-compatible adapter. Grok is xAI's writing provider; Groq is a different provider and also offers a transcription route.

`AIManager` selects the configured provider/model. Model discovery can query a provider's list, with curated fallbacks and manual model IDs. Pricing labels are provider-data dependent; only OpenRouter returns a price classification from its catalog. `SecretStore` keeps one key per provider as `safeStorage` ciphertext in `secrets.json`, and the renderer receives only a masked value. The service streams normalized events, cancels stale work, applies bounded cache keys and timeouts, retries a temporary failure at most once, and can make one corrective language attempt. It does not silently switch providers. A 401 blocks further requests for that provider until the key is changed or tested. The mock provider is for deterministic testing and development.

Speech transcription has only OpenAI and Groq HTTP routes and its own provider/model setting. It is independent of the writing provider. Stage 7 reports live writing generation through OpenRouter; other writing adapters and the speech routes were exercised with mocks. Those tests do not prove current live availability or speech quality. [Diagram source](diagrams/ai-provider-architecture.mmd).

## 11. Language processing architecture

![Language pipeline](diagrams/language-pipeline.svg)

Local detection combines script inspection, a Hinglish lexicon and `tinyld`. The writing language catalog in `src/shared/ai/types.ts` is English, Hindi, Hinglish, Hindi-English mixed, French, German, Spanish, Portuguese, Italian, Dutch, Arabic, Urdu, Bengali, Punjabi, Gujarati, Tamil, Russian, Ukrainian, Chinese, Japanese, Korean, and unknown. The popup offers the corresponding explicit output choices except unknown. ScriptGuard compares expected and output scripts, makes one corrective request where appropriate, then warns or rejects according to the action; it is a guard, not a proof of linguistic quality. Personal Dictionary protects configured terms through prompt and validation behavior; writing style changes prompt instructions.

For speech, spoken hints are Auto, English, Hindi, Hindi-English mixed, Urdu, Arabic, French, Spanish, German, and Tamil. Preferred output choices are Preserve, English, Hindi in Devanagari, Roman Hinglish, Urdu, Gujarati, Bengali, Punjabi, Tamil, Arabic, French and Spanish. The recognition hint influences transcription. The output preference is applied later to the transcript, possibly with the selected writing provider. Original + Preserve bypasses writing AI and returns the original transcript. Explicit Hindi transliteration is a separate selected-text action. Synthetic language tests cover scripts and retries; live multilingual accuracy and physical Unicode/RTL insertion remain pending. [Diagram source](diagrams/language-pipeline.mmd).

## 12. Native Windows integration

The .NET 10 `TypeEase.Agent.exe` is a supervised child process using JSON-RPC 2.0 over private stdin/stdout. It uses UI Automation first for selection. Per-app policy can allow a guarded clipboard fallback, chiefly for historical Word 2010 behavior. Mouse selection gestures and `Ctrl+Alt+Space` can trigger capture; there is no general keyboard selection auto-detection. Security filters reject passwords, protected controls, excluded processes, elevated targets and stale or mismatched foreground/selection state. Unknown apps do not gain clipboard capture by default. Selected-app restriction is off by default; when on, an empty list denies every external app, and locked exclusions still win.

`Ctrl+Alt+Space` is the default Capture selected text shortcut. Settings > Shortcuts can record, save, cancel or reset a replacement. The helper checks Windows registration before main commits the setting. Windows conflicts and overlapping Push-to-Talk combinations leave the previous shortcut in place. The saved accelerator is registered on the next launch.

Apply uses `TextReplacer.cs`, never UIA `SetValue`. It revalidates window, focused element, selection and policy, then uses target input with clipboard snapshot/ownership checks and restoration. A bounded Unicode typing fallback exists for selected-text replacement. A failed check blocks replacement. Read-only capture may support Copy-only content actions. Automatic voice insertion uses separate guarded adapters: standard Win32 Edit, a narrow `notepad.exe`/`RichEditD2DPT` path with paragraph and UTF-16 caret handling, bounded UIA/hosted-editor ranges and focused Word NativeOM. Teams and Word physical insertion remain unverified. Unsupported insertion offers Copy only when recording was safely allowed; unknown writability blocks recording. Clipboard restoration and target-app Undo for current physical combinations remain acceptance gaps.

Approved held voice shortcuts are **Ctrl+Space**, **Ctrl+F9**, **Ctrl+F10**, and **Ctrl+F11**. Ctrl+Space is paused while the TypeEase main window has focus; the manual drawer is available there. Saved legacy `Ctrl+Alt+letter` values are migrated explicitly. Modifier-only pairs and Windows-key combinations are unsupported. The hold threshold is configurable from 200 to 350 ms, default 300 ms. A third key during an active hold vetoes recording.

## 13. Voice typing architecture

Recording eligibility is separate from insertion capability. A focused editor must provide explicit writable-range evidence; missing/mixed writability, password/read-only fields, unknown controls and policy exclusions fail closed. TextPattern2, when available, must report an active collapsed caret in the selection. Win32 Edit and narrow Notepad adapters remain; Stage 13B.4 adds guarded UIA/hosted-editor and focused Word NativeOM paths. Teams' owner diagnostic reached a writable Edit with a collapsed selection, a descendant document owner and same-element selection owner. The latest containment guard follows at most four safe same-process parents before reading text and rechecks afterward. This source correction has no subsequent physical insertion acceptance. Earlier read-only Document/unfocused Pane reports remain unresolved evidence. Word previously exposed a focused Pane without writable text patterns; its NativeOM path and bounded STA timeout still need live acceptance. Unknown writability blocks recording; failed insertion retains explicit Copy only when recording was safely allowed. No messages are sent. Copy dismisses the overlay 500 ms after confirmed success. Packaged builds ignore the development transcript fixture and provider overrides.

Review/error/cancelled overlays expand to at most 440 x 192 DIP within the original monitor work area; capture stays 280 x 64 DIP and never activates the overlay. Long messages wrap and can scroll on unusually small displays. Only an explicit new held shortcut arms another recording. The app picker reuses the portaled themed menu, searches names/executables and validates candidates before persistence. See the Stage 13B.8 report for current verification limits.

![Voice architecture](diagrams/voice-architecture.svg)

The pipeline is microphone, renderer `MediaRecorder`, in-memory bounded audio, main voice session, OpenAI or Groq transcription, original transcript, optional writing/language conversion, validation, then Copy or native insertion. Recording requires explicit activation and permission. The maximum audio payload is 8 MiB and maximum recording time is 120 seconds; schema validation also checks a minimum duration. The recorder stops tracks and releases buffers on stop, cancel and errors. No persistent audio file is created by the app. Audio is sent to the configured cloud transcription provider.

![Recording lifecycle](diagrams/recording-state.svg)

The PTT overlay has preparing, listening, stopping, transcribing, improving, inserting, review, completed, cancelled and error states. It does not activate over the target while capturing/processing; terminal review states permit Copy/Close interaction. A hold, target or policy change can cancel a session. Auto-insert is off by default and is allowed only after opt-in plus fresh native target verification. A copy fallback retains the output when direct insertion is unsupported. The [PTT workflow](diagrams/workflow-ptt.svg) and [sequence](diagrams/ptt-sequence.svg) show these branches. [Architecture source](diagrams/voice-architecture.mmd); [state source](diagrams/recording-state.mmd).

## 14. Database and storage design

![Database ER diagram](diagrams/database-er.svg)

The actual SQL.js/SQLite migration creates `history_entries`, `usage_events`, and an FTS4 virtual table `history_fts`. The FTS table indexes `original_text` and `result_text` from history via insert, update and delete triggers; it is not an independent business entity. `usage_events` has no foreign key to history and does not store text. `history_entries` has a text ID, timestamp, app identity, mode, variation, languages, original and result text, and action. Usage rows have timestamp, app/mode/language/action, optional latency, tokens, model and word count. History indexes cover time, app, language and mode; usage indexes cover time, action and language.

History text is written only when `privacy.keepHistory` is enabled. Retention choices are 7, 30 or 90 days, or forever. FTS4 supports search; History adds filters and pagination. The DB export is debounced by 500 ms and written through a temporary file and rename. Schema version uses `PRAGMA user_version`; migration runs in a transaction. A corrupt DB is copied to `typeease.db.bak` before a fresh DB is created, or history is unavailable if backup fails. `settings.json` and `secrets.json` are separate `electron-store` files; secrets hold Windows-encrypted ciphertext, with no plaintext fallback. The observed packaged user-data root is `%APPDATA%\typeease-ai`, superseding older historical path descriptions. The installer leaves this folder on uninstall. [ER source](diagrams/database-er.mmd).

## 15. Security and privacy architecture

![Trust boundaries](diagrams/security-boundaries.svg)

The renderer boundary uses sandboxing, context isolation, disabled Node integration, CSP and narrow preloads. Main IPC checks sender, frame and origin and validates payloads with Zod. Renderers do not directly reach the helper, database, secret store or provider credentials. The helper's standard streams are private to the supervised local child. Native rules reject sensitive controls and verify the foreground target again before input. Clipboard operations snapshot data, suppress temporary replacement text from clipboard history where implemented, and restore only while ownership remains with TypeEase. The app does not automatically send a message.

The microphone boundary grants audio permission only for an armed trusted window/session. Voice audio is temporary in memory, then crosses to the selected cloud transcription provider. Writing text crosses to the selected writing provider on invocation. History can retain original/result text locally by default unless disabled; users can clear it. Provider-side retention and processing are outside this app's control. Public artifacts must omit owner databases, logs, profile paths, credentials and unreviewed screenshots.

The updater requires trusted policy, a newer exact installer name, size and SHA-512 metadata, downloaded-byte and Authenticode publisher checks, and a user-approved restart. That path is disabled in the unsigned candidate. Known residuals include a native private-pipe line allocation before its one-million-character parser bound, a `safeStorage` synchronous API deprecation and unreviewed physical clipboard cases. The historical Stage 12 audit reported 14 moderate development-tool findings; Stage 13B.6 did not repeat that dependency audit. No zero-risk or independent-audit claim is made. [Diagram source](diagrams/security-boundaries.mmd).

## 16. User interface architecture

The main React window holds Dashboard, History, Settings and the manual voice drawer. Settings groups General, AI, Apps, Appearance, Language, Writing Style, Shortcuts, Privacy, Advanced and About views. Separate windows implement the nonactivating selection button, writing popup and voice overlay. Light, Dark and Follow Windows themes share design tokens; reduced-motion preferences are supported. Stage 13B.6 packaged checks exercised fresh-profile screens at 100%, UI geometry at forced 125% and 200%, 900 x 600 minimum size, menu focus and one label's contrast. Stage 12 additionally recorded forced 150% checks. Actual mixed-monitor DPI, full keyboard/Narrator review and all voice states remain pending.

![Synthetic Stage 12 popup](images/stage12-popup-synthetic.png)

*Stage 12 synthetic packaged popup capture. The result is test text; Apply is disabled because the synthetic selection is stale. This image is not a physical editor compatibility demonstration.* No fabricated screenshot is used. Eight writing clips run the development popup controller with synthetic selections and an offline mock provider. The other eight writing clips show illustrative result states. Settings clips use an isolated profile. These clips demonstrate the interface. Live AI quality, real microphone use and editor insertion require separate tests.

## 17. Windows distribution architecture

![Windows deployment](diagrams/windows-deployment.svg)

`electron-vite` builds main, four preloads and renderers. Electron Builder packages the ASAR app with SQL.js WASM, migration SQL, icons, licenses and a separate self-contained, untrimmed .NET 10 `win-x64` helper. NSIS creates an assisted per-user installer without elevation. It offers a Start Menu entry and optional desktop shortcut, does not run immediately after setup, and preserves user data on uninstall. Auto-start is off by default and uses the packaged executable with `--startup` only after an explicit setting change. The tray remains available for hidden startup and close-to-tray behavior.

The local installer is `release/TypeEase-AI-Setup-1.0.0.exe`. Version 1.0.0 for Windows x64 is 180,137,013 bytes (171.792 MiB). SHA-256 `d956cdb87263b7c85204733c3202a8d56cfeae42ed572c426767d44c2db72fe3`. All 405 extracted application files match the unpacked build. Helper 0.6.0 uses protocol 4 and includes .NET 10.0.15. Helper EXE SHA-256 `f6e224d7d346f73f9485f870194484eb52081f08e4c5696007c72bf670137e81`. DLL SHA-256 `1ab4809b984090955d54a4f755536b7e2d84b7cd67f16495e9cc3d58284fed2f`. The installer is unsigned. Windows may show a publisher or SmartScreen warning. Production updates are disabled. Clean-VM install and upgrade remain pending. [Diagram source](diagrams/windows-deployment.mmd).

## 18. Testing and quality assurance

Vitest covers TypeScript services, shared contracts, React/Electron UI behavior and mocked provider transport. xUnit covers native parser, selection, security, hotkeys, voice target and replacement logic. Distribution checks inspect packaged resources, WASM, helper files, PE architecture, dependency notices and forbidden files. Stage reports record historical interactive checks; their scope must be read alongside the current compatibility matrix.

| Checkpoint | Recorded result | Scope |
| --- | --- | --- |
| Stage 4 | 141 Vitest passed | Mock popup and UI logic |
| Stage 9 | 129 native tests passed | SQLite/history stage record |
| Stage 11 | 881 Vitest passed, 3 skipped; 188 native passed, 13 excluded | Distribution checkpoint |
| Stage 12 (historical) | **908 Vitest passed, 3 skipped, 0 failed; 189 native passed, 0 failed** | Historical checkpoint |
| Stage 13B.6 | **954 Vitest passed, 3 skipped, 0 failed; 308 native passed, 0 failed** | 1,262 passing automated cases; 13 desktop clipboard cases excluded |
| Stage 13B.8 | 960 Vitest passed, 3 skipped, 0 failed. 316 native passed, 0 failed. | 13 physical clipboard cases excluded. |
| Stage 13B.15 | 998 Vitest passed, 3 skipped, 0 failed. 335 native passed, 0 skipped, 0 failed. | 13 physical clipboard cases excluded. Seven diagnostic collector checks passed. |

Stage 13B.6 build/strict typechecks, zero-warning lint, native Release publish and distribution verification passed. Actual isolated development fresh/restart checks loaded the current helper. Packaged checks at 100% (fresh-profile capture), 125% and 200% (UI geometry), plus a hidden restart, verified navigation, themed dropdowns, selected-app validation, settings/history persistence and graceful helper shutdown. All 12 providers were unconfigured in a fresh profile; no secrets file, personal history, dictionary or instructions were present. Development mock overrides were ignored. Network/startup-write counters stayed zero. These controlled checks disabled detection and voice and do not verify physical shortcut registration, microphones or external editors.

The three Vitest skips are live-provider cases. Thirteen clipboard-dependent native cases were deliberately excluded to avoid touching the owner's clipboard; they are not passes. Stage 12 lint, strict TypeScript, production build, native publish, resource verification and runtime `npm audit --omit=dev` passed in recorded logs. The historical Stage 12 full npm audit reported 14 moderate development-tool findings, zero high/critical; that is not a new Stage 13B.6 dependency audit. Historical OpenRouter writing generation was live-verified in Stage 7; Stage 12 used mocks and made no paid calls. Physical editor, microphone, clipboard/Undo, clean-VM lifecycle and eight-hour soak remain pending.

## 19. Performance and engineering decisions

Stage 12 sent one cold and 60 warm synthetic popup states per packaged run, timing main-process send through a DOM marker and next animation frame. Warm p95 ranged **33.71-34.28 ms** across 100%-200% forced scaling and hidden restart. It excludes native capture, policy/controller activation, AI generation and total trigger-to-visible time. A prior pre-contrast cold substage sample of 448.31 ms remains in the evidence and was not treated as the final warm result.

The short hidden idle smoke sampled 13 times over 61.7021 seconds with eight processes including the helper. CPU averaged **0.10959%** and peaked at **0.51010%** normalized over 12 logical processors. Private bytes fell 14.3555 MiB during that short interval; this does not establish eight-hour stability or a low absolute memory footprint. A synthetic in-memory 10,000-row SQLite/FTS history list query took **35.2 ms** under shared suite load. Real microphone startup, transcription latency and full writing workflow latency were not benchmarked.

The helper is supervised and stopped on exit. AI and voice sessions cancel stale work. Cache keys include provider/model, prompt and language context; the AI service bounds entries and lifetime. Database exports are debounced and flushed during graceful shutdown after pending native writes. The self-contained helper makes the installer larger but removes a separate .NET runtime prerequisite. These are design choices, not measured speed improvements.

## 20. Compatibility and known limitations

The current [eight-capability matrix](compatibility-matrix.md) separates capture, popup, selected-text Apply, read-only Copy, PTT recording, direct voice, clipboard restoration and Undo. The summary below retains its Stage 12 evidence notation: **I/U** means implemented with synthetic/native tests but physical acceptance pending; **C/U** means Copy fallback implemented but physical use pending; **U** means unverified in a physical Stage 12 editor.

| Target | Capture | Popup | Apply | Read-only Copy | PTT | Direct voice | Clipboard restore | Undo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Standard Win32 Edit | I/U | U | I/U | C/U | U | I/U | U | U |
| Modern Notepad `RichEditD2DPT` | I/U | U | I/U | C/U | U | I/U | U | U |
| Word, Outlook | U | U | U | C/U | U | Copy-only | U | U |
| Chrome/Edge text controls | U | U | U | C/U | U | Copy-only | U | U |
| Gmail, ChatGPT web, WhatsApp, Teams | U | U | U | C/U | U | Copy-only | U | U |
| Visual Studio Code | U | U | U | C/U | U | Copy-only | U | U |

Historical Stage 2-6 checks did capture, show a popup and apply in specific Notepad, Chrome textarea and Word 2010 cases, with some clipboard/Undo observations. They do not cover the current full matrix or current voice insertion. Modern Notepad direct insertion is a narrow adapter with synthetic Unicode/RTL cases, not a broad RichEdit claim. The installer is unsigned, production updates are disabled, and other editor combinations are unverified. Copy-only fallback, physical microphone/provider quality, clipboard restoration and Undo, clean-VM install/upgrade/uninstall and eight-hour soak need controlled acceptance.

## 21. Project structure

```text
TypeEaseAI/
  src/
    main/            Electron lifecycle, policy, AI, voice, storage, updates
    preload/         Typed bridges for four renderer windows
    renderer/        Main UI, popup, selection button, voice overlay
    shared/          Zod contracts, settings, AI and voice types, UI pieces
  native/
    TypeEase.Agent/  C# helper and xUnit tests
  tests/             Vitest unit and opt-in live checks
  build/             Installer resources and disabled update policy
  scripts/           Native publish, package and verification tools
  docs/              Architecture, stage records, SDD and local evidence
  resources/         Runtime assets and development native output
  electron-builder.yml
  package.json
```

`release/` and `out/` are generated build outputs. `docs/evidence/` contains local raw QA material and is not a blanket public artifact. Stage 13B replaces the blanket documentation exclusion with an explicit reviewed allow-list. Public SDD, diagrams, guide, approved media and the sanitized current report are included; raw evidence, historical stage reports and unreviewed snapshots remain ignored. See [public-file inventory](PUBLIC-FILES.json).

## 22. Future improvements

Future work includes physical compatibility runs for each editor and capability, wider safe insertion adapters only after target/clipboard/Undo checks, an offline speech option, additional shortcut choices if Windows behavior can be proven safe, a signed distribution source and publisher, live language-quality evaluation, clean-VM lifecycle testing, accessibility review, and an eight-hour soak. General keyboard selection auto-detection is deferred pending reliable UIA focus rebinding and duplicate suppression. Accounts, sync and a backend proxy are not part of this build.

## 23. Conclusion

TypeEase verifies a target before it changes text. On a fresh launch of the Stage 13B.7 unpacked app, the owner held the shortcut once in the empty Teams self-chat composer. Listening did not appear. The exact failing step for that hold is unknown. Physical Word insertion and installed-app acceptance are also open.

The Stage 13B.15 packaged profile showed 12 unconfigured providers, empty history, an empty dictionary and empty Custom Instructions. The runtime ignored development overrides and made zero provider fetches during QA. Physical first-hold activation, editor insertion and clipboard recovery remain separate acceptance items. [Compatibility matrix](compatibility-matrix.md).

## Source and evidence map

Implementation: [`package.json`](../package.json), [`electron-builder.yml`](../electron-builder.yml), [`src/main/index.ts`](../src/main/index.ts), [`src/main/ipc.ts`](../src/main/ipc.ts), [`src/main/ai/`](../src/main/ai/), [`src/main/voice/`](../src/main/voice/), [`src/main/selection/`](../src/main/selection/), [`src/main/storage/`](../src/main/storage/), [`src/shared/`](../src/shared/), [`native/TypeEase.Agent/`](../native/TypeEase.Agent/), and [`src/renderer/`](../src/renderer/). The SQL table definitions are in [`001_init.sql`](../src/main/storage/migrations/001_init.sql).

Design and current review: [Stage 13B.8](stages/STAGE-13B.8.md), [architecture](architecture.md), [IPC protocol](ipc-protocol.md), [compatibility matrix](compatibility-matrix.md), [Stage 13B.6](stages/STAGE-13B.6.md), [Stage 13B.4](stages/STAGE-13B.4.md), [user guide](USER-GUIDE.md), [media manifest](media-manifest.json) and [recording plan](MEDIA-RECORDING-PLAN.md). Historical Stage 1–12 reports and raw logs remain local, pending separate evidence review.
