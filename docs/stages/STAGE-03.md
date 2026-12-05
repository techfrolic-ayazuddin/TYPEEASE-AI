# Stage 3: Automatic mouse-selection detection and per-app rules

**Status:** Complete, verified on Windows 11 on 2026-12-04 (see "Open items").

> The Stage 3 prompt received was **truncated** in section 11 ("Settings → Apps: Display recently
> detected applications…"). Everything up to that point is implemented. For the missing remainder, the
> established pattern was followed: an Apps rules UI, real-app verification, documentation and a final
> report. Any requirement in the missing part still has to be checked against this list.

## Goal

Select text with the mouse in a supported app → the existing **Improve** button appears automatically
(no shortcut) → the user clicks it → the selection is captured and shown in the Selection Debug panel.
No AI processing, no replacement. Ctrl+Alt+Space remains the fallback.

Stage 2 already showed the button after mouse gestures (an approved scope change). Stage 3 hardens that
into a policy-driven, secure pipeline and adds pause/disable, per-app rules and diagnostics.

## What changed

### Native helper (TypeEase.Agent 0.3.0, protocol v2)

| Area                | Implementation                                                                                                                                                                                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hook thread         | `MouseSelectionWatcher` now runs `WH_MOUSE_LL` plus a foreground WinEvent hook on a **dedicated thread** with its own message loop; started and stopped with `autoDetect.enabled`. No keyboard hook.                                                                                                            |
| Gestures            | `GestureTracker`: drag ≥ 6 px (or the system drag threshold) **and** ≥ 120 ms; double/triple click from `GetDoubleClickTime` + `SM_CXDOUBLECLK`/`SM_CYDOUBLECLK`                                                                                                                                                |
| Settle / queue      | Hook callback only records; a 250 ms timer (replaced by newer gestures) queues a probe on the capture worker                                                                                                                                                                                                    |
| False positives     | Window moved/resized during the drag (rect at mouse-down vs. now) or drag started on title bar/scrollbar/border (`WM_NCHITTEST`, DPI-converted) → `non-text-gesture`; pointer released > 48 px from the selection → `gesture-not-on-selection`; selection without a visible rectangle → `selection-not-visible` |
| `SecurityFilter.cs` | Blocked processes (terminals, shells, password managers, credential prompts); element checks (password, enabled, read-only/editable, keyboard-focusable, control type); text 2–4,000 chars (min configurable)                                                                                                   |
| `AppRules.cs`       | `uia-auto`, `clipboard-auto`, `hotkey-only`, `disabled`; unknown apps → UIA only, never clipboard                                                                                                                                                                                                               |
| Duplicates          | `DuplicateFilter`: same window + text fingerprint within 2 s is dropped                                                                                                                                                                                                                                         |
| Diagnostics         | `selection.probe` for every attempt (result, reason, method, length, latency, editable, optional ≤ 40-char preview); `foreground.changed`                                                                                                                                                                       |
| App names           | `AppIdentity.AppName` from the executable's version resource                                                                                                                                                                                                                                                    |

### Electron

| File                                                               | Role                                                                                                                                                                                                         |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/main/selection/selection-coordinator.ts`                      | Replaces `selection-service.ts` (same responsibilities, extended): policy + pause checks, sessions, de-duplication, foreground-change cancellation, single button, Compatibility Lab ring buffer, known apps |
| `src/main/selection/policy-engine.ts`, `app-rules.default.ts`      | Defaults + user overrides → effective mode; security-locked rules cannot be overridden; rules for the helper                                                                                                 |
| `src/main/selection/detection-state.ts`, `detection-controller.ts` | Active / Paused (15 min, 1 h, until resumed) / Disabled; persisted; timed pauses auto-resume, also after restart                                                                                             |
| `src/main/selection/helper-config.ts`, `selection-session.ts`      | Pure config builder and session/duplicate tracker                                                                                                                                                            |
| `src/main/app/tray.ts`                                             | Full tray menu, violet (active) / grey (paused, disabled) icon, status tooltip                                                                                                                               |
| Settings → General                                                 | Master switch "Selection assistance", pause controls                                                                                                                                                         |
| Settings → Apps                                                    | Recently detected apps first, per-app mode (Auto / Auto + clipboard / Shortcut / Off), reset to default, add by executable name, search, minimum selection length                                            |
| Settings → Advanced → Compatibility Lab                            | Last 20 attempts with app, process, method, length, latency, editable, result, reason; dev-only previews; Refresh / Clear; helper and detection status                                                       |
| Sidebar / Dashboard                                                | Real Active / Paused / Off status with Resume / Pause 15 min                                                                                                                                                 |

### Default rules

| App                                                                 | Mode                 | Note                                                                                                                                                                     |
| ------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Notepad, Chrome, Edge, Outlook (classic/new), WhatsApp, Teams       | Auto                 | Edge/Outlook/WhatsApp/Teams not yet verified                                                                                                                             |
| Microsoft Word                                                      | **Auto + clipboard** | Deviation from the suggested "UIA-Auto": UIA is still tried first, but Word 2010 (verified) exposes no UIA text, so pure UIA-Auto would remove working Stage 2 behaviour |
| VS Code, Excel                                                      | Off                  | User can enable                                                                                                                                                          |
| Windows Terminal, cmd, conhost, PowerShell, pwsh, password managers | Off, **locked**      | Security filter; cannot be enabled                                                                                                                                       |
| Unknown apps                                                        | Auto (UIA only)      | Never the clipboard                                                                                                                                                      |

## Privacy

- Probes read text only to validate it; it is not sent to Electron (`selection.available` carries a hash).
- Previews (≤ 40 chars) are produced only when Electron asks (development builds), kept in memory for the
  Compatibility Lab and never logged or persisted. Password fields never produce a preview.
- `settings.json` stores rules, pause state and recently detected **app names** only.
- Verified: none of 9 test strings (including the password value) appear in the log or settings.

## Verification

### Automated

| Check                                                  | Result                                                                                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dotnet build` (warnings as errors) / `dotnet test`    | Pass, **107** xUnit tests (gestures, security filter, app rules, duplicates, heuristics, v2 config validation, plus all Stage 2 tests)               |
| `npm run typecheck` / `npm run lint` / `npm run build` | Pass                                                                                                                                                 |
| `npm test`                                             | Pass, **74** Vitest tests (policy engine, default rules, pause/resume/disable, helper config, sessions, protocol v2 schemas, settings, IPC contract) |

### Manual (real apps, real input)

| Scenario                                                                                                | Result                                                              |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Notepad drag / double / triple click → button, no shortcut; click → captured                            | ✅ focus and selection kept                                         |
| Same selection again within 2 s                                                                         | ✅ `duplicate`, single button                                       |
| Quick 40 ms flick                                                                                       | ✅ ignored                                                          |
| Chrome textarea drag → button                                                                           | ✅                                                                  |
| Chrome read-only page text                                                                              | ✅ `read-only`, no button                                           |
| Chrome password field double-click                                                                      | ✅ `password-field`, nothing read                                   |
| Chrome page scrollbar drag with an existing selection                                                   | ✅ no button (after fix)                                            |
| Word 2010 drag → `likely` button → click → clipboard capture, clipboard pixel-exact                     | ✅                                                                  |
| Word 2010 title-bar move (and back)                                                                     | ✅ `non-text-gesture` (after fix)                                   |
| Windows Terminal drag and hotkey                                                                        | ✅ `blocked-terminal`, 0 ms                                         |
| Excel 2010 cell drag                                                                                    | ✅ `app-disabled`, 1 ms                                             |
| Notepad rule Off / Shortcut / reset                                                                     | ✅ `app-disabled` / `hotkey-only-app` + hotkey works / back to Auto |
| Unlock cmd.exe, invalid app names, invalid mode/pause                                                   | ✅ refused                                                          |
| Tray menu: all items rendered; Pause 15 min, Resume, Disable, Enable, Settings clicked in the real menu | ✅ icon grey while paused/disabled, tooltip shows "Paused until …"  |
| While paused: no detection at all; Ctrl+Alt+Space still registered                                      | ✅                                                                  |
| Disabled: hotkey unregistered and auto-detect off                                                       | ✅                                                                  |
| Pause "until resumed" survives restart                                                                  | ✅                                                                  |
| Timed pause survives restart and auto-resumes at its end time                                           | ✅ resumed at the exact second                                      |
| Helper crash → restart                                                                                  | ✅ 1.34 s                                                           |
| App quit → helper exits                                                                                 | ✅ code 0, no processes left                                        |
| Privacy scan of log and settings                                                                        | ✅ 0 occurrences                                                    |

### Bugs found and fixed during verification

1. A scrollbar drag that scrolled the selection out of view still offered the button (no visible
   rectangle was treated as "unknown geometry"). Now `selection-not-visible`.
2. The title-bar hit-test used physical pixels for DPI-unaware apps (Word 2010 on a 125 % monitor), so
   it missed the caption. Converted with `PhysicalToLogicalPointForPerMonitorDPI`.
3. Hit-testing at probe time is wrong after a window move (the window is no longer there). Window moves
   and resizes are now detected by comparing the window rectangle at mouse-down with the rectangle at
   probe time.
4. The Compatibility Lab table overflowed and hid the preview; the preview moved under the app name.

## Open items

- Not tested: Edge, Outlook, **WhatsApp Desktop and Microsoft Teams** (running with real conversations on
  the test machine; deliberately not driven), VS Code (in use as the development editor), Microsoft 365
  Office, elevated apps, real password-manager windows.
- Win11 Notepad's custom tab-strip title bar reports itself as client area; a title-bar drag there is
  still refused (UI Automation does not see a text selection), but by a different check.
- The tray menu is drawn by Electron, so it is not visible to UI Automation; it was exercised by
  keyboard (arrow keys + Enter) and verified by screenshots and resulting state.
- Still pending from earlier stages: Electron 31 → current upgrade; button window 24 px taller than the
  pill (Windows minimum popup height).
