# Compatibility matrix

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
| TypeEase main window and floating assistant | Observations and sizes from the isolated Electron run are in the [Stage 10 record](stages/STAGE-10.md). |
