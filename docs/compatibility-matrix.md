# Compatibility matrix

## v1.1.1 experimental prerelease

| Target | What the evidence supports | Delivery advice |
| --- | --- | --- |
| Disposable classic Windows Edit | Generated 3, 4 and 5 minute runs in both modes inserted. Both 15 minute cases required review. Previously verified direct replacement and Undo. | Use only on a verified, unchanged selection or caret. |
| Modern Notepad | Separate guarded paste path. No new physical OS clipboard test. | Review first. Check the caret before pasting. |
| Chrome | Editable local test controls passed metadata checks on repeat. Read-only and password controls rejected. | No confirmed delivery to live sites. |
| Edge and Firefox | Probe did not establish the intended test controls. | Unverified. |
| Word, Office 14 | Disposable window failed foreground proof twice. Pane alone cannot establish writability. | No write. |
| Teams, ChatGPT, Gmail, WhatsApp, Outlook, VS Code | No new verified end-to-end run. Hosted or custom editors can change identity. | Review and use Copy only where permitted. |

A verified target at start is insufficient for insertion. Restrictions and identity must still pass at delivery. A protected or excluded target can block the operation entirely. Never force focus. At the duration cap, on missing segments, or beyond the automatic delivery length guard, keep the result for review.


## Development v1.1.1

Stage 15H.1 verified direct replacement and Undo in isolated classic Windows Edit controls. Modern Notepad keeps guarded paste. A single passive Chromium text child can now establish range scope under strict conditions. Browser detection did not establish product-level delivery. Word and Firefox probes lacked a verified target. See the [local application scorecard](future/EDITOR-COMPATIBILITY-SCORECARD.md) for limits and pending tests.

Local Stage 15H results in docs/future/UNIVERSAL-EDITOR-COMPATIBILITY.md separate fixture coverage from product verification. Automatic insertion requires a stable writable target and full-result validation. No new live app certification.

## Stage 13B.15 review

The current release had zero cold and zero warm physical Voice Typing attempts. The last recorded owner labels and scope are below. Build identity and exact controls were unavailable for some owner reports.

| Editor | Latest available evidence |
| --- | --- |
| Notepad | Owner reported Working. Native Edit and RichEdit guard tests cover supported controls. |
| Google Chrome | Owner reported Working. Earlier local fixtures exposed writable controls. |
| Microsoft Edge | Owner did not test. Earlier local fixtures exposed writable controls. |
| Mozilla Firefox | Owner reported Failed. Different probes exposed a writable Group or a read-only Document. The failing hold has no attributable trace. |
| Brave | Owner reported Copy-only. No editor-specific trace. |
| ChatGPT in browser | Owner reported Failed. The composer has no controlled reproduction. |
| ChatGPT Desktop | Owner did not test. No compose test. |
| Microsoft Teams | Owner reported Copy-only. The fresh Stage 13B.7 first hold never reached Listening. A later installed trace associated by the owner with Teams reached Preparing and cancelled at 371 ms. Later holds produced transcripts and one offered Copy. The trace lacks a host identifier and native cancellation reason. |
| Microsoft Word | Owner reported Failed. NativeOM has automated coverage. A writable blank document and insertion still need a physical run. |
| VS Code | Owner reported Failed. No editor-specific trace. |
| Google Docs and Gmail | Owner reported Copy-only. No document or composer trace. |
| WhatsApp Desktop and Outlook | Owner did not test. |

An activation or Preparing event does not establish Listening or recording. For this release, physical transcription, automatic insertion, completed Copy, clipboard restoration and Undo remain open. A verified writable target may offer Copy when insertion cannot be verified. Unverified or protected targets block recording. [Historical Stage 13B.8 results](stages/STAGE-13B.8.md).

## Stage 13B.8 evidence boundary (2026-12-09)

On a fresh launch of the Stage 13B.7 unpacked app, the owner held the shortcut once in the empty Teams self-chat composer. Listening did not appear. The exact failing step for that hold is unknown. Physical Word insertion and installed-app acceptance were also open. The Stage 13B.8 build passed 960 application tests and 316 native tests. Production updates were disabled. [Stage 13B.8 results and owner checklist](stages/STAGE-13B.8.md).

## Historical Stage 13B.4 verification status (2026-12-09)

This table records the Stage 13B.4 checkpoint. Implemented adapters do not establish actual app compatibility.

| Surface | Evidence | Pending |
| --- | --- | --- |
| Development | Normal npm fresh/restart runs verified the latest containment helper with a matching Release DLL hash and an isolated profile | Owner editor acceptance |
| Teams desktop | Latest --teams report: writable focused Chrome Edit, collapsed selection inside the document, descendant document owner and same-element selection owner. Bounded containment guard implemented | Verify the new shared scope guard live; actual insertion, clipboard restoration and Undo |
| Word | Owner schema 1: focused Win32 Pane without patterns, recording blocked; focused `_WwG` NativeOM adapter implemented | Latest second report captured Terminal; Word NativeOM, recording, insertion, formatting, clipboard and Undo pending |
| Notepad | Prior owner success; native adapter preserved and regression tests passed | New physical recording/insertion/clipboard/Undo regression |
| Chrome local textarea / contenteditable | Capability-based UIA path implemented | Separate real checks of each control; no browser compatibility claim |
| Copy overlay | Actual development overlay with mocked clipboard, plus stale-session/timer unit cases | Physical Copy confirmation |
| Other real web/chat apps | No new tests | No Gmail, WhatsApp, Outlook or other app compatibility claim |

See [Stage 13B.4](stages/STAGE-13B.4.md) for the fixed-transcript fixture, separate recording/transcription/insertion evidence and owner checklist. No installer rebuild occurred at that checkpoint.

## Stage 13B.2 verification status (2026-12-08)

| Surface | This stage's evidence | Remaining acceptance |
| --- | --- | --- |
| Development app | Actual fresh/restart windows, renderer/preload, settings persistence, helper, duplicate rejection and shutdown passed | Owner confirmation before installer rebuild |
| Notepad | Existing narrow native adapter unchanged; owner previously reported working insertion | New physical recording, insertion, Unicode, Undo and clipboard regression pending |
| Teams self-chat | No actual composer metadata collected; existing unsupported adapter remains Copy-only | Empty composer in the authorized self-chat, ownership/caret/recording/Copy checks pending; no sending |
| Word | No actual blank-document metadata collected; no verified native voice insertion adapter | Writable/protected/read-only document identity, caret, recording, Unicode/multiline and Undo pending |
| Chrome / Edge | Local fixture structure and Electron sandboxed preview checked | Each browser's textarea/input/contenteditable/read-only/password voice checks pending |
| Real web apps | No checks performed | Teams web, Gmail and WhatsApp have no new compatibility claim |

The explicit metadata-only probe never authorizes insertion. Automated tests and fixture preview cannot establish real editor compatibility. See [Stage 13B.2](stages/STAGE-13B.2.md) for the owner checklist and exact limits.

## Stage 13B.1 capability status (2026-12-08)

No new external-editor acceptance result is claimed in this stage. The owner reports Notepad working; that report is separate from this run's automated checks. App names select policy, never prove editability or insertion safety.

| Target/control capability | Recording eligibility | Automatic insertion | This stage's actual editor test |
| --- | --- | --- | --- |
| Standard Win32 Edit / Notepad RichEditD2DPT | Existing non-password editable checks | Existing exact HWND/PID/runtime/text/caret adapter; clipboard ownership and post-paste checks | Not performed |
| Teams WebView composer | Only with focused owned writable UIA range, enabled/focusable/runtime identity and allowed app policy | Copy-only; no verified composer insertion adapter | Blocked: desktop RPC unavailable |
| Word Document | Explicit IsReadOnly=false on an owned UIA text range; active TextPattern2 caret if offered, consistent with one selection | Copy-only; no verified Word insertion adapter | Blocked: desktop RPC unavailable |
| Chrome / Edge textarea or contenteditable | Same capability checks; a readable Document alone is insufficient | Copy-only unless the existing native Edit adapter is actually proven | Not performed |
| WhatsApp / Outlook / VS Code | Same capability checks, no app-name exception | Copy-only without a verified native target | Not performed |
| Password, protected/read-only, unknown writable range, excluded/elevated/own app | Blocked | Blocked | Fail-closed rules/unit tests only |

`GetCaretRange` proves an active caret only when its provider reports active=true and the collapsed caret lies inside the single owned selection. When TextPattern2 is absent, the provider must expose a single owned selection/insertion range with explicit writable evidence. These checks authorize recording with explicit Copy; they do not authorize a new insertion method. UIA ancestors cannot lend editability to an unknown focused child. Mixed/unsupported range attributes fail closed.

The actual Teams self-chat, disposable Word document, browser fields, focus-change, clipboard-race and Undo acceptance checks remain pending. No live transcript, owner chat, microphone or document was read.


## Stage 13B verification

No application implementation, settings schema or protocol changed in Stage 13B. Development and packaged builds normally share `%APPDATA%\typeease-ai`; retained credentials after reinstall are the existing user's local state. The extracted installer passed resource inspection and a fresh isolated profile showed all 12 providers unconfigured, with empty history, instructions and dictionary. Windows safeStorage encryption is separate from the packaging-exclusion proof.

Teams hosted-WebView ownership checks support selection identity but provide no verified voice composer/caret adapter. VoiceTarget accepts only standard Edit or the narrow `notepad.exe` / `RichEditD2DPT` case. Unsupported targets remain Copy-only. Enabling auto-insert cannot change this boundary. No real Teams draft, microphone or clipboard test was performed. Current checks and media scope are in [Stage 13B](stages/STAGE-13B.md). Historical sections below retain their checkpoint dates.


## Stage 12 capability status (2026-12-08)

This table describes the current acceptance gap. Historical checks below retain their original
scope and do not establish Stage 12 compatibility across all capabilities.
U = unverified in a physical Stage 12 editor. I/U = narrow implementation and synthetic/native
regressions exist, but physical acceptance is pending. C/U = Copy fallback is implemented;
physical interaction remains unverified. No clipboard eligibility was broadened.

| Application | Capture | Popup | Selected Apply | Read-only Copy | PTT recording | Direct voice | Clipboard restore | Undo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Standard Win32 Edit | I/U | U | I/U | C/U | U | I/U | U | U |
| Modern Notepad RichEditD2DPT | I/U | U | I/U | C/U | U | I/U | U | U |
| Microsoft Word | U | U | U | C/U | U | Copy-only | U | U |
| Microsoft Outlook | U | U | U | C/U | U | Copy-only | U | U |
| Chrome textarea | U | U | U | C/U | U | Copy-only | U | U |
| Microsoft Edge | U | U | U | C/U | U | Copy-only | U | U |
| Gmail | U | U | U | C/U | U | Copy-only | U | U |
| ChatGPT web | U | U | U | C/U | U | Copy-only | U | U |
| WhatsApp Desktop | U | U | U | C/U | U | Copy-only | U | U |
| WhatsApp Web | U | U | U | C/U | U | Copy-only | U | U |
| Microsoft Teams | U | U | U | C/U | U | Copy-only | U | U |
| Visual Studio Code | U | U | U | C/U | U | Copy-only | U | U |

The actual isolated TypeEase packaged window passed synthetic popup rendering, selected-app UI,
dropdown placement/focus and restart tests. Those checks did not capture or alter these editors.
Native Notepad adapter tests cover synthetic Unicode, multiline and RTL cases; they are not proof
of physical insertion. The owner checklist is in `stage12-owner-acceptance.md`.

## Historical evidence follows

Only results that were **actually tested** are marked as verified. Test machine: Windows 11 Pro
(10.0.26200), two monitors (125 % and 100 % scaling). Input was real mouse and keyboard events
(`SendInput` / `mouse_event`) driven by a script; results were read from the app (Selection Debug,
Compatibility Lab) over the DevTools protocol.

Legend: ✅ verified · ❌ verified to be refused (by design) · — not tested

## Microsoft Teams (new client) investigation (2026-12-05)

Investigated read-only on the user's self-chat ("… (You)"), composer only; nothing typed or sent.

| Check                     | Finding                                                                                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Process / identity        | Foreground window `ms-teams.exe` (MSIX, `MSTeams_26288.2004.5269.3420`), class `TeamsWebView`. Content is rendered by `msedgewebview2.exe` in child windows.      |
| Per-app rule              | `ms-teams.exe` → Auto (`uia-auto`). Not blocked.                                                                                                                 |
| SecurityFilter            | Not involved (Teams and WebView2 are not terminals or password managers).                                                                                        |
| UI Automation             | Composer = `Edit` "Type a message" (CKEditor 5), **process `msedgewebview2.exe`**, TextPattern + ValuePattern, not read-only, not password, keyboard-focusable. |
| Cause (before the fix)    | The helper rejected any focused element whose process differs from the foreground window's (`FocusMismatch` → `unsupported-application`), so no button.          |
| Fix (TypeEase.Agent)      | `Apps/HostedContent.cs`: focus in another process is accepted only if that process owns a window **inside** the target's top-level window and is not blocked.     |
| Live check after the fix  | — not completed: Teams was switched away/minimized during the test window, so the guarded script clicked nothing. Pending (Stage 12).                            |

Unit tests: `HostedContentTests` (renderer inside the window accepted; unrelated process, embedded terminal or
password manager, unreadable process name rejected). Same pattern likely affects other WebView2/CEF hosts
(WhatsApp Desktop, new Outlook `olk.exe`); not tested.

## Stage 5: real AI engine (2026-12-04)

No OpenAI API key was available, so **no live generation was verified**. Real OpenAI was reached with an
invalid key only; the AI flow in the apps ran against a local Responses-API-compatible **test server**
(real SDK, SSE stream and app code; canned outputs).

| Application                | Monitor | Popup + streaming      | Modes / output language                         | Language badge              | Typing right after | Notes                                                                                    |
| -------------------------- | ------- | ---------------------- | ----------------------------------------------- | --------------------------- | ------------------ | ---------------------------------------------------------------------------------------- |
| Windows Notepad            | 100 %   | ✅                     | ✅ Professional, Fix Grammar, Friendly, → Hindi | ✅ English, Hinglish, Hindi | ✅ (Stage 4)       | All error states, cancellation, cache, copy, invalid key (also against real OpenAI: 401) |
| Google Chrome `<textarea>` | 125 %   | ✅                     | ✅ Professional                                 | ✅ English                  | ✅                 |                                                                                          |
| Microsoft Word 2010        | 125 %   | ✅ (clipboard capture) | —                                               | ✅ English                  | —                  | First Improve click after opening the document did not register; second worked           |

| Live check against api.openai.com | Result                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| Test connection, invalid key      | ✅ HTTP 401 → "Invalid API key" (435 ms)                                             |
| Improve, invalid key              | ✅ Responses API 401 `invalid_api_key` → popup "API key invalid or expired" (349 ms) |
| Generation with a valid key       | — not tested (no key)                                                                |

## Stage 4: floating assistant popup, mock AI (TypeEase.Agent 0.4.0, 2026-12-04)

| Application                                  | Monitor (scale)   | Opens next to the selection        | Focus / selection kept          | Controls                                                        | Copy                                | Typing in the app right after        |
| -------------------------------------------- | ----------------- | ---------------------------------- | ------------------------------- | --------------------------------------------------------------- | ----------------------------------- | ------------------------------------ |
| Windows Notepad (Store 11.2609)              | Secondary (100 %) | ✅ 8 px below, left edge aligned   | ✅ after every click            | ✅ all modes, variations, language, Show changes, pin, tooltips | ✅ clipboard = result, popup closes | ✅ goes to Notepad (Ctrl+Z restores) |
| Google Chrome (stable), `<textarea>`         | Primary (125 %)   | ✅ 515×310 px window = 412×248 DIP | ✅                              | ✅ mode + Show changes                                          | —                                   | ✅ goes to the textarea              |
| Microsoft Word **2010** (32-bit, unlicensed) | Primary (125 %)   | ✅ at the mouse-up point (no rect) | ✅ (clipboard capture restored) | ✅ variation                                                    | ✅                                  | ✅ goes to Word                      |

Also verified in the real app (Notepad unless noted):

| Scenario                                                       | Result                                                                  |
| -------------------------------------------------------------- | ----------------------------------------------------------------------- |
| English / Hinglish / Hindi demo sentences                      | ✅ badge English / Hinglish / Hindi, curated result, Devanagari renders |
| Ctrl+Alt+Space (no button)                                     | ✅ popup opens with the result                                          |
| "Hi there" (too short)                                         | ✅ "Select a little more text", no generation                           |
| `#mockerror` (development-only error hook) → Retry             | ✅ error state, Retry runs again, Open TypeEase AI / Dismiss shown      |
| ~900-character paragraph                                       | ✅ streams, card grows to 350 px, result scrolls                        |
| Outside click (unpinned)                                       | ✅ closes                                                               |
| Outside click (pinned)                                         | ✅ stays open                                                           |
| Alt+Tab (unpinned / pinned)                                    | ✅ closes / stays with "Selection changed", Copy only                   |
| New selection while unpinned popup is open (Word)              | ✅ mouse-down closes it; new button → new popup                         |
| Pinned popup dragged aside, new selection → Improve            | ✅ refreshes in place (no unmount/flicker), keeps the user's position   |
| Drag by the header                                             | ✅ moves; clamped to the monitor's work area                            |
| Apply                                                          | ✅ disabled, tooltip "Available in Stage 6", click does nothing         |
| Opening the popup                                              | ✅ clipboard untouched (only Copy writes it)                            |
| Close → reopen several times                                   | ✅ (after fixing a regression; see STAGE-04.md)                         |
| Privacy scan of logs, settings and profile for 10 test strings | ✅ 0 hits                                                               |

Not verified: a 150 % or 200 % monitor (not available; covered by unit tests only), a monitor left of or
above the primary with negative coordinates (unit tests only), dragging the popup across monitors,
high-contrast mode, Edge, Outlook, WhatsApp, Teams, Microsoft 365 Office.

## Stage 3: automatic detection (TypeEase.Agent 0.3.0, 2026-12-04)

| Application                                  | Control                    | Default mode     | Auto button (no shortcut)              | Ctrl+Alt+Space        | Method             | Notes                                                                                                                                                                            |
| -------------------------------------------- | -------------------------- | ---------------- | -------------------------------------- | --------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows Notepad (Store 11.2609)              | Document (`RichEditD2DPT`) | Auto             | ✅ drag, double-click, triple-click    | ✅                    | UIA                | 3–44 ms. Repeat within 2 s → duplicate. 40 ms flick → ignored. Title-bar drag → no button.                                                                                       |
| Google Chrome (stable)                       | `<textarea>`               | Auto             | ✅ drag                                | ✅ (Stage 2)          | UIA                | Page scrollbar drag → no button (`selection-not-visible` / `gesture-not-on-selection`).                                                                                          |
| Google Chrome                                | Read-only page text        | Auto             | ❌ `read-only`                         | —                     | —                  | No button for non-editable web content.                                                                                                                                          |
| Google Chrome                                | `<input type="password">`  | Auto             | ❌ `password-field`                    | ❌ (Stage 2)          | —                  | Nothing read.                                                                                                                                                                    |
| Microsoft Word **2010** (32-bit, unlicensed) | Document                   | Auto + clipboard | ✅ drag (`likely`) → click captured    | ✅                    | Clipboard fallback | No UIA TextPattern. 100–200 ms. Clipboard restored pixel-exact. Title-bar move → `non-text-gesture` (after fix). Office shows an Activation Wizard on start that must be closed. |
| Microsoft Excel **2010**                     | Cells                      | Off              | ❌ `app-disabled` (1 ms, nothing read) | —                     | —                  | Default rule.                                                                                                                                                                    |
| Windows Terminal (cmd)                       | Console                    | Blocked          | ❌ `blocked-terminal` (0 ms)           | ❌ `blocked-terminal` | —                  | Cannot be unlocked in Settings → Apps.                                                                                                                                           |
| Notepad with user rule **Off**               |                            | Off              | ❌ `app-disabled`                      | ❌ `app-disabled`     | —                  | Settings → Apps override.                                                                                                                                                        |
| Notepad with user rule **Shortcut**          |                            | Shortcut         | ❌ `hotkey-only-app`                   | ✅                    | UIA                |                                                                                                                                                                                  |

Not tested (no claim made): Microsoft Edge, Outlook (classic/new), **WhatsApp Desktop**, **Microsoft
Teams** (both running on the test machine with real conversations; not driven to avoid sending
messages), VS Code (default Off; the development editor was in use), Microsoft 365 Word/Excel, Firefox,
Slack, elevated (admin) apps, password managers (blocked by process name, not exercised).

## Stage 2: Ctrl+Alt+Space and the Improve button (TypeEase.Agent 0.2.0)

| Application         | Version / control         | Improve button | Ctrl+Alt+Space      | Method             | Notes                                                                       |
| ------------------- | ------------------------- | -------------- | ------------------- | ------------------ | --------------------------------------------------------------------------- |
| Windows Notepad     | Store app 11.2609         | ✅             | ✅                  | UIA                | 3–50 ms, selection rectangle reported, focus and selection kept             |
| Google Chrome       | `<textarea>`              | ✅             | —                   | UIA                | 3–6 ms                                                                      |
| Google Chrome       | `<input type="text">`     | —              | ✅                  | UIA                |                                                                             |
| Google Chrome       | `<input type="password">` | ❌             | ❌ `password-field` | —                  | Fail-closed                                                                 |
| Microsoft Word 2010 | Document                  | ✅ (`likely`)  | ✅                  | Clipboard fallback | 104–590 ms; 1 of 2 drag attempts showed no button (Stage 2, not reproduced) |

## Clipboard preservation (clipboard fallback)

Verified during Word captures with a clipboard containing **image + HTML + text** (.NET DataObject:
CF_BITMAP, HTML Format, CF_UNICODETEXT), in Stage 2 and again in Stage 3:

| Format       | Result                                                                |
| ------------ | --------------------------------------------------------------------- |
| Unicode text | ✅ identical                                                          |
| HTML Format  | ✅ identical                                                          |
| Image        | ✅ pixel-identical (64×48, RGB SHA-1 `2B03ACB7426F` before and after) |
| Format list  | ✅ identical                                                          |

Also covered by automated tests on the real clipboard (text/HTML/DIB/PNG, CF_BITMAP pixel-exact, empty
clipboard, user copied during capture, oversized clipboard).

Add rows only after testing them, with the method, the result and the date.

## Stage 6: Apply / text replacement (TypeEase.Agent 0.6.0, 2026-12-04, MockAIProvider)

Apply replaces the captured selection with the result through the native helper. Verified with real mouse
and keyboard input. The AI provider is independent of Apply, so the deterministic mock was used.

| Application                  | Capture method | Apply    | Clipboard restored | Ctrl+Z undo                   | Focus kept | Notes                                                     |
| ---------------------------- | -------------- | -------- | ------------------ | ----------------------------- | ---------- | --------------------------------------------------------- |
| Windows Notepad (Store 11.x) | UIA            | ✅ paste | ✅                 | ✅ restores original          | ✅         | Selection's trailing newline preserved (lines not merged) |
| Google Chrome `<textarea>`   | UIA            | ✅ paste | ✅                 | ✅ restores original          | ✅         | 125 % monitor                                             |
| Microsoft Word **2010**      | clipboard      | ✅ paste | ✅                 | ✅ restores original (Ctrl+Z) | ✅         | Re-copies the selection to verify before replacing        |

Safety states (Notepad):

| Scenario                                            | Outcome             | Popup                                               |
| --------------------------------------------------- | ------------------- | --------------------------------------------------- |
| Selection changed before Apply (collapsed to caret) | `selection-changed` | "Selection changed in the app. Use Copy instead."   |
| Foreground switched to another window before Apply  | `target-changed`    | "Target app is no longer active. Use Copy instead." |

Covered by native unit tests (not driven by hand): clipboard snapshot/restore round-trip (text/HTML/RTF/image/
file list via the Stage 2–3 fallback), the **clipboard race** (a user Ctrl+C mid-Apply is not overwritten),
Windows-history / cloud-clipboard exclusion markers, CRLF normalisation, `text.replace` params validation.

Not tested (not claimed): an elevated/admin target, a paste-blocked app (so the Unicode-typing fallback is
only unit-tested), Gmail compose, WhatsApp Desktop, Microsoft Teams, Microsoft 365 Word/Excel. A full,
individually-verified 20-attempt run was not completed (testing was stopped); dozens of successful `applied`
outcomes were logged but not each undo-verified.

## Stage 10 review

| Target | Stage 10 observation |
| --- | --- |
| Microsoft Teams self-chat | Unverified. Teams was outside the foreground when checked. No chat was opened and no selection, Apply or send action was attempted. |
| Notepad and Chrome textarea | Interactive multiline replacement and target-app undo remain unverified in this run. |
| Hosted WebView2 focus | Automated ownership checks cover positive PID and window ancestry. These tests establish helper policy only. |
| TypeEase main window and floating assistant | Observations and sizes from the isolated Electron run are in the Stage 10 record (local historical record `STAGE-10.md`). |

## Stage 10.5D voice review (7 December 2026)

| Surface | Verification |
| --- | --- |
| Main-window Voice typing Drawer | Isolated Electron dev app: 900×600, 1100×720 and 1440×900; dark/light/system, nine cases at existing display scale and nine at devicePixelRatio 2. Drawer stays within viewport without document horizontal overflow. Screenshots inspected. |
| Recording/transcription UI | Synthetic oscillator MediaStream and mocked OpenAI multipart response only. No media request before Record; one upload after Stop; review shown; tracks ended after Stop, blur and Cancel; no automatic extra upload. Native startup disabled in QA. |
| Actual microphone and Windows permission/device UX | Unverified. Unit tests cover denied/missing/busy device, disconnect, late permission, limits and cleanup; these are not hardware observations. |
| OpenAI/Groq live transcription | Unverified. Official contracts reviewed and adapters mocked; no paid call or quality claim. Other writing providers are not exposed as transcription options. |
| Global shortcut | Registration/conflict/unregister behavior mocked. Existing Ctrl+Alt+Space preserved. Actual OS conflict testing remains unverified. |
| Native insertion / external targets | Voice is Copy-only. No caret insertion, target capture, Apply or send operation exists. Existing selection Apply tests remain; no new external-app insertion compatibility claim. |
| Clipboard | UI checked explicit Copy failure with unavailable helper. Native clipboard-interacting tests excluded to preserve the active user's clipboard; no actual QA clipboard write. |
| Physical multi-monitor / mixed-DPI moves | Unverified. Forced 200% rendering establishes layout behavior only. |
| Language quality and accessibility | Language/mode mappings, guards and labeled states covered by deterministic checks. Actual speech accuracy, screen-reader and full keyboard review remain unverified. |

See Stage 10.5D (local historical record `STAGE-10.5D.md`) for commands, exact counts, the locked shared native build output and isolated publish result.

## Stage 10.5D.1 background voice (7 December 2026)

Stage D's Copy-only statement above describes its manual workflow. D.1 adds opt-in native insertion with this deliberately narrow support:

| Target / path | Support and evidence |
| --- | --- |
| Standard Win32 Edit | Implemented identity/text/caret/selection validation, addressed WM_PASTE, exact result verification and clipboard restoration. Pure native tests pass; actual app insertion/undo/clipboard acceptance remains unverified. |
| Modern Notepad / RichEdit, Chrome textarea/contenteditable, other editors | No insertion claim. Copy-only if UIA proves a safe editable nonpassword field; unknown properties reject capture. |
| Password / security-blocked / disabled / elevated / own process | Rejected before capture. Deterministic tests cover decisions; actual Windows field behavior pending. |
| Native held shortcut and foreground changes | Configured-key polling and session-only foreground WinEvent implemented; real key events and switch-away/back behavior not exercised by synthetic Electron QA. |
| Floating overlay | Actual Electron window and WebAudio/MediaRecorder exercised with synthetic oscillator stream and mocked helper/provider. Main-window visibility/focus, clipping, waveform and cleanup assertions are separate from native integration results. |
| Real microphone, unplug/device changes, language accuracy | Unverified; no hardware microphone or paid request used. |
| Clipboard, undo, external applications | No actual clipboard or external-app insertion used. Thirteen existing clipboard-interacting native cases intentionally excluded. |
| Shared native publish | Blocked by running helper PID 25596 locking the shared DLL. Isolated Stage105D1-QA publish passed; owner must close/restart the running app and publish before testing native PTT. |

See Stage D.1 (local historical record `STAGE-10.5D.1.md`) for exact results, screenshots and physical mixed-DPI/accessibility limits.

## Stage 10.5E: shortcut and insertion verification boundary

| Combination/target | Implemented behavior | Actual verification |
| --- | --- | --- |
| Ctrl+Space | New-user default; registered; IME warning | TS routing/capture + native mapping tests; synthetic Electron lifecycle; physical keys unverified |
| Ctrl+F9/F10/F11 | Approved alternatives; registration failure reported | Mapping/recorder tests; F9 synthetic UI capture; physical/local-app conflicts unverified |
| Saved Ctrl+Alt+letter | Retained unchanged until explicit migration | Settings and native mapping regression tests |
| Ctrl+Win, Ctrl+Alt, Alt+Win, Ctrl+Shift | Unsupported modifier-only pairs | No reliability claim; system/layout/accessibility behavior not proven |
| Alt+Space, Shift+Caps Lock, long Tab, F12 | Rejected | Validation tests; no interception or suppression |
| Standard Win32 Edit | Existing guarded insertion implementation | Injected-delegate native tests only; real paste/Ctrl+Z unverified |
| Modern Notepad/RichEdit, Chrome textarea/contenteditable, VS Code, Office, chat apps | No verified direct insertion; Copy when accessible/safe, otherwise reject | No application compatibility claim |

No hardware microphone, human audio, live provider request, clipboard mutation or external-app insertion was used in Stage E automated QA. Synthetic UI checks do not prove keyboard layout, accessibility or mixed-monitor behavior.

Stage E final native verification: shared publish succeeded after the original helper exited. An isolated production-app launch loaded the published DLL (hash recorded in Stage E), connected with protocol v4 / helper 0.6.0 and shut its child down cleanly. This startup check used capture disabled and does not establish keyboard or paste compatibility.

## Stage 10.5E.1: current evidence boundary

| Target or feature | Implemented behavior | E.1 verification |
| --- | --- | --- |
| Ctrl+Space, Ctrl+F9/F10/F11 | Registered fallback presets; saved Ctrl+Alt+letter preserved | Mapping/lifecycle tests pass; physical hold/release, IME/Fn/local conflicts await owner |
| Ctrl+Win, Ctrl+Alt, Alt+Win, Ctrl+Shift | Unsupported | Windows/layout/third-key investigation; no new enabled-time hook |
| Standard Win32 Edit | Existing addressed paste with identity, text, caret and clipboard gates | Deterministic native tests; actual paste/restoration/Ctrl+Z await owner |
| Modern Notepad | Narrow `notepad.exe` / `RichEditD2DPT` addressed-paste adapter with CR paragraph/UTF-16 offsets; all identity and clipboard gates retained | 8 December follow-up: deterministic multiline/Hindi/emoji and eligibility tests pass; actual Notepad paste/restore/undo remain unverified |
| Other RichEdit controls | No added adapter; safe accessible fields may use Copy | No wider RichEdit compatibility claim |
| Chrome and Edge textarea/contenteditable | No added adapter; safe accessible fields may use Copy | Architecture reviewed; real browser caret/paste not exercised |
| Word and Gmail compose | No verified voice insertion adapter | Not exercised; no document or message changes |
| WhatsApp and Teams | No verified voice insertion adapter | Not exercised; no private conversations accessed or messages sent |
| Floating overlay | Nonactivating window, waveform, Copy fallback and cleanup | Synthetic Electron runs at DPR 1.25 and 2, dark/light/system; no overflow; zero main-window shows/focuses during the measured voice flow |
| Native rapid release/repress | Release latched until session end | Added deterministic event-state tests; physical hook delivery awaits owner |
| Real speech and microphone | Existing explicit recording workflow | No real audio, paid request or hardware quality verdict |

Detailed build/launch results, measured timing scope and the owner checklist are in Stage E.1 (local historical record `STAGE-10.5E.1.md`). Earlier stage publish results do not establish that the currently running owner instance uses E.1 binaries.

## Stage 10.5E.2: multilingual voice verification

| Area | Evidence and limit |
| --- | --- |
| Spoken/output preference separation | Deterministic OpenAI/Groq multipart tests: spoken hint only; auto/mixed omit it. Independent writing route remains. No live request. |
| Hindi, English, mixed, Urdu → required output | Mocked transcript/answer matrix across all six voice modes; validation, one corrective retry, original fallback and stale cancellation tested. Does not establish speech or translation quality. |
| Settings and manual drawer | Actual isolated Electron app; dark/light/system, 900×600 and 1200×760, both surfaces. Associated labels/help, tab eligibility, no horizontal overflow, shared saved values, disk persistence, renderer reload and language-only reset checked. Native helper mocked; no audio/provider/clipboard access. Full app restart persistence remains an owner check. |
| Win32 Edit / narrow modern Notepad adapter | Native production code unchanged. Four deterministic Unicode/RTL/emoji/paragraph/UTF-16 caret cases added. Actual target insertion, undo and clipboard restoration were not performed. |
| Other applications | Existing Copy-only/unsafe-target boundaries unchanged; no new browser, Word or messaging-app insertion support claimed. |
| Current helper | Isolated native publish passed; its DLL SHA-256 equals the existing shared E.1 helper. No owner process stopped or shared binary replaced. |

The owner reports the existing PTT workflow works. This is not a new live multilingual acceptance result. See Stage E.2 (local historical record `STAGE-10.5E.2.md`) for the remaining checks and final result.

## Stage 11 distribution verification

Packaged `--startup` restart at forced device scale factor 2 also passed: the main window stayed hidden until QA opened it, saved preferences and one synthetic history record survived, and the helper exited after graceful shutdown. Startup registration writes and update network calls were intercepted and remained zero. The Apps menu also stayed within the viewport at the minimum 900 x 600 window size. This does not establish whole-page layout quality at every scale.

Windows 11 x64 on this development host: production packaged app launch with a fresh isolated profile, native helper connection, SQL database creation, disabled update UI, close-to-tray and graceful helper shutdown passed. Apps writing-mode menus passed in dark/light at interface scales 90/100/110, including keyboard focus and application-override reset. These are synthetic automation results, not microphone, clipboard, editor-insertion or clean-VM compatibility claims.

Windows 10 editions, clean Windows without developer runtimes, actual install/upgrade/uninstall, OS startup registration, signed update delivery and physical tray/menu interaction remain owner acceptance tasks. See stages/STAGE-11.md and evidence/STAGE-11 for final logs/screenshots.
