# Native helper IPC protocol

Stage 13B.1 keeps protocol v4 and settings v5; no channel or payload shape changes. Voice begin returns existing bounded reason strings such as `password-field`, `read-only-field`, `editable-range-unverified`, `accessibility-timeout`, `target-changed` and `caret-insertion-unverified`. The renderer receives actionable messages from main; it cannot submit arbitrary insertion text or arm recording itself. A successful begin with insertable=false permits recording/explicit Copy only. The existing native insertion/session checks remain mandatory. No app name grants an insertion exemption.

## Stage 13B verification

No application implementation, settings schema or protocol changed in Stage 13B. Development and packaged builds normally share `%APPDATA%\typeease-ai`; retained credentials after reinstall are the existing user's local state. The extracted installer passed resource inspection and a fresh isolated profile showed all 12 providers unconfigured, with empty history, instructions and dictionary. Windows safeStorage encryption is separate from the packaging-exclusion proof.

Teams hosted-WebView ownership checks support selection identity but provide no verified voice composer/caret adapter. VoiceTarget accepts only standard Edit or the narrow `notepad.exe` / `RichEditD2DPT` case. Unsupported targets remain Copy-only. Enabling auto-insert cannot change this boundary. No real Teams draft, microphone or clipboard test was performed. Current checks and media scope are in [Stage 13B](stages/STAGE-13B.md). Historical sections below retain their checkpoint dates.


## Stage 12 additive settings and capture semantics

Settings IPC accepts `apps.restrictToSelected` (boolean) and `apps.selectedApps` (at most
100 validated executable basenames). Entries normalize whitespace and case, reject paths and
invalid names, and deduplicate. Defaults preserve older v5 settings and unrelated preferences.
The renderer cannot grant permission beyond locked safety rules. Main supplies effective rules
through existing `config.update`; no new native RPC method or protocol version is introduced.
Main cancels active capture/PTT/popup state when policy changes, and PTT awaits reconfiguration.
Native queued capture/probe work carries a policy generation. Selection `timestamp` is the UTC
capture-start time, not completion time. After invalidation, main rejects delayed hotkey results
started at or before invalidation (including malformed timestamps and same-millisecond cases).

Security review: the one-million-character parser limit is enforced after a native line is read.
The private child stdin transport is not a public socket, but an unbounded line allocation remains
a local robustness limitation; the stated limit does not bound the initial ReadLine allocation.

Contract between the Electron main process and `TypeEase.Agent.exe`. **Protocol version 5** (Stage 15K.1B).

- **Transport:** the helper's stdin (Electron → helper) and stdout (helper → Electron).
- **Framing:** newline-delimited JSON. One UTF-8 JSON object per line, `\n` terminated. Embedded newlines
  inside strings are escaped, so a message never spans lines. Max line length: 1,000,000 chars.
- **Format:** [JSON-RPC 2.0](https://www.jsonrpc.org/specification). Batch requests are not supported.
- **stdout is protocol-only.** The helper redirects `Console.Out` to stderr. stderr carries fatal/plain
  diagnostics, which Electron logs as `[agent:stderr]` warnings.
- **Only the main process talks to the helper.** Renderers never see this protocol.

Sources of truth: `native/TypeEase.Agent/src/TypeEase.Agent/Ipc/*.cs` and `Selection/SelectionModels.cs`,
`src/main/helper/protocol.ts`, `src/shared/types/helper.ts`. Keep all of them in sync with this file.

### Version history

| Version | Stage | Changes                                                                                                                                                                                                                                                            |
| ------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1       | 2     | Initial protocol                                                                                                                                                                                                                                                   |
| 2       | 3     | `config.update.apps` (per-app modes) and `config.update.detection` replace `selection.clipboardFallbackApps`; `selection.available` gains `fingerprint` and `mode`; new notifications `selection.probe` and `foreground.changed`; `app.appName`; new failure codes |
| 3       | 4     | New request `clipboard.copy` (the popup's explicit Copy). `pointer.down` and `foreground.changed` are also used to dismiss the assistant popup                                                                                                                     |
| 4       | 6     | New request `text.replace` (Apply). `selection.detected` carries `runtimeId` (the focused element's UI Automation runtime id, re-verified before replacement)                                                                                                      |

| 5       | 15K.1B | New request `window.focus`, for using the popup with the keyboard. Explicit captures (shortcut, button) accept one character; `detection.minLength` only decides when the Improve button appears |

**Stage 7 made no change to this protocol.** Multi-provider AI is entirely a
main-process concern: the new `ai:*` IPC is renderer ↔ main (see `docs/architecture.md` → Stage 7 and
`src/shared/types/channels.ts`), and provider API calls go from the main process directly to each provider's
HTTPS endpoint. The native helper neither knows nor cares which AI provider is active.

Electron refuses a helper whose `ready.protocolVersion` differs from its own.

## Lifecycle

```
Electron                                   TypeEase.Agent.exe --parent-pid <electron pid>
   │ spawn (windowsHide, piped stdio)  ─────▶ message-only window + message loop
   │ ◀───────────── notification  ready {version, pid, protocolVersion: 5, isElevated}
   │ request config.update  ───────────────▶ RegisterHotKey, start/stop mouse-hook thread, rules, limits
   │ ◀───────────── response {hotkey, autoDetect, strategy, appRules}          state = connected
   │ request ping (every 5 s, 2 s timeout) ─▶
   │ ◀── notifications: selection.available / selection.probe / selection.detected /
   │                    pointer.down / foreground.changed / log
   │ request selection.capture (button click) ─▶ capture ─▶ response = capture result
   │ request clipboard.copy (popup Copy click) ─▶ write CF_UNICODETEXT ─▶ {copied, length}
   │ request text.replace (popup Apply click) ─▶ verify + replace ─▶ {outcome, method, clipboardRestore}
   │ request shutdown ─────────────────────▶ responds, posts WM_QUIT, exits 0
```

The helper also exits on its own when **stdin reaches EOF** or when the **parent process exits**.

Supervisor policy (`src/main/helper/helper-supervisor.ts`):

| Situation                                   | Behaviour                                                             |
| ------------------------------------------- | --------------------------------------------------------------------- |
| No `ready` within 8 s, or protocol mismatch | kill, treat as crash                                                  |
| 2 consecutive ping failures                 | kill, treat as crash                                                  |
| Unexpected exit                             | state `disconnected`, restart after 0.5 s, 1 s, 2 s, 4 s … (max 30 s) |
| Stable for 60 s                             | failure counter resets                                                |
| More than 8 consecutive failures            | state `failed`, no more restarts                                      |
| App quit                                    | `shutdown` → close stdin → wait 1.5 s → kill if still running         |

## Automatic detection (Stage 3)

```
WH_MOUSE_LL (own thread) → gesture: drag ≥ 6 px and ≥ 120 ms | double click | triple click
   (system double-click time and rectangle; gestures over TypeEase AI windows ignored)
→ 250 ms settle (a newer gesture replaces a pending one) → capture-worker thread:
   foreground app → per-app mode → security filter (blocked apps, elevated)
   → window moved/resized during the gesture? or started on title bar/scrollbar/border? → reject
   → UI Automation (800 ms) → element checks (password, enabled, editable, focusable, control type)
   → text checks (min length, ≤ 4,000) → visible on screen? pointer released near it?
   → duplicate filter (same window + text within 2 s)
→ selection.probe (always, diagnostics) and selection.available (only when offerable)
```

Probes never use the clipboard. In `clipboard-auto` apps without UI Automation text (Word 2010) the
button is offered with `confidence: "likely"` and the clipboard is only used after the user clicks.

## Requests (Electron → helper)

### `ping`

No params. Result:
`{ "pong": true, "version": "0.4.0", "pid": 1234, "uptimeMs": 5021, "hotkeyRegistered": true, "autoDetectActive": true }`

### `config.update`

All members optional; unknown properties are rejected (`-32602`).

```json
{
  "hotkey": { "enabled": true, "accelerator": "Ctrl+Alt+Space" },
  "selection": { "strategy": "auto" },
  "autoDetect": { "enabled": true },
  "apps": {
    "defaultMode": "uia-auto",
    "rules": [
      { "process": "notepad.exe", "mode": "uia-auto" },
      { "process": "winword.exe", "mode": "clipboard-auto" },
      { "process": "excel.exe", "mode": "disabled" }
    ]
  },
  "detection": { "minLength": 2, "maxLength": 4000, "settleDelayMs": 250, "includePreview": false }
}
```

| Member                     | Notes                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hotkey.accelerator`       | `Ctrl`/`Alt`/`Shift`/`Win` + one key (`A`–`Z`, `0`–`9`, `F1`–`F24`, `Space`); needs Ctrl, Alt or Win. An invalid value never removes a working registration. |
| `selection.strategy`       | `auto`, `uia-only`, `clipboard-only` (developer diagnostics; clipboard still only in `clipboard-auto` apps)                                                  |
| `autoDetect.enabled`       | Start/stop the mouse-hook thread (off while paused or disabled)                                                                                              |
| `apps.defaultMode`         | Mode for apps without a rule. `clipboard-auto` is downgraded to `uia-auto`: unknown apps never use the clipboard.                                            |
| `apps.rules`               | ≤ 200 entries; `process` is an executable name (`name.exe`, no path)                                                                                         |
| `apps.*.mode`              | `uia-auto`, `clipboard-auto`, `hotkey-only`, `disabled`                                                                                                      |
| `detection.minLength`      | 1–100 characters (after trimming). Automatic detection only: a capture that the user asks for accepts any length from 1                                      |
| `detection.maxLength`      | `minLength`–100,000; Electron sends 4,000                                                                                                                    |
| `detection.settleDelayMs`  | 100–1,000; Electron sends 250                                                                                                                                |
| `detection.includePreview` | Add a ≤ 40-char preview to `selection.probe` (Electron: development builds only)                                                                             |

Result:

```json
{
  "hotkey": {
    "enabled": true,
    "accelerator": "Ctrl+Alt+Space",
    "registered": false,
    "errorCode": "already-registered",
    "error": "Ctrl+Alt+Space is already in use by another application."
  },
  "autoDetect": { "enabled": true, "active": true },
  "strategy": "auto",
  "appRules": 25
}
```

`hotkey.errorCode`: `invalid-accelerator`, `already-registered` (Win32 error 1409), `register-failed`.

**Security-blocked processes** are disabled by the helper regardless of rules: terminals and shells
(`windowsterminal.exe`, `wt.exe`, `openconsole.exe`, `conhost.exe`, `cmd.exe`, `powershell.exe`,
`pwsh.exe`, `powershell_ise.exe`, `wsl.exe`, `bash.exe`, `mintty.exe`, `putty.exe`, `alacritty.exe`,
`wezterm-gui.exe`) and password managers / credential prompts (`1password.exe`, `keepass.exe`,
`keepassxc.exe`, `bitwarden.exe`, `lastpass.exe`, `dashlane.exe`, `enpass.exe`, `nordpass.exe`,
`roboform.exe`, `keeper.exe`, `keeperpasswordmanager.exe`, `protonpass.exe`, `passwordsafe.exe`,
`credentialuibroker.exe`, `consent.exe`, `logonui.exe`, `lockapp.exe`).

### `selection.capture`

Params: `{ "trigger": "button" | "debug" }`. Runs one capture now. Result: a
[capture result](#capture-result) (`busy` failure if one is running). Electron timeout: 6 s.

### `clipboard.copy` (v3)

Params: `{ "text": string }` (1–100,000 characters, not only whitespace; unknown properties rejected).
Replaces the clipboard with that text as `CF_UNICODETEXT`. Result: `{ "copied": true, "length": 42 }`.
Runs on the capture worker, so it never overlaps a clipboard capture. Electron timeout: 4 s.

Sent **only** when the user clicks **Copy** in the assistant popup. It is the one deliberate clipboard
write: the user asked for it, so the previous clipboard content is not restored. The text is never logged.

### `text.replace` (v4)

Apply: replace the originally captured selection with the AI result. Built by the main process from the
stored capture (never from the renderer). Runs on the capture worker, so it never overlaps a capture.

Params:

```jsonc
{
  "targetWindow": "0x1A2B",     // the captured window handle; must still be in the foreground
  "expected": "...",            // the originally captured selection (re-verified before replacing)
  "replacement": "...",         // the AI result (1..100000 chars, CRLF normalised by the helper)
  "method": "uia" | "clipboard",// how the selection was captured
  "runtimeId": "7.42.1" | null, // focused element's UIA runtime id (compared when present)
  "sessionId": 5,               // popup session id, for correlation only
  "allowTyping": true           // allow the bounded Unicode-typing fallback (≤ 500 chars)
}
```

Result:

```jsonc
{
  "outcome": "applied",         // see below
  "method": "paste" | "typing" | null,
  "clipboardRestore": "restored" | "skipped-user-changed" | "failed" | null,
  "reason": "selection-changed" | null   // a stable, text-free code on failure
}
```

| outcome             | meaning                                                                         |
| ------------------- | ------------------------------------------------------------------------------- |
| `applied`           | The text was replaced. The target keeps its own undo (Ctrl+Z).                  |
| `selection-changed` | The current selection no longer matches what was captured. Nothing was changed. |
| `target-changed`    | The captured window is no longer in the foreground. Nothing was changed.        |
| `elevated-target`   | The target runs elevated and cannot be driven.                                  |
| `unsupported`       | Password/read-only/disabled/no-text control.                                    |
| `failed`            | Input was blocked or the paste could not be confirmed.                          |
| `cancelled`         | Another capture/replace was already running (busy).                             |

Safety (all in the helper, fail-closed): the foreground window must still be the target; the focused element
must be a non-password, enabled text control in the same process (UIA runtime id compared when known); for
UIA captures the current selection text must still equal `expected`; for clipboard captures a fresh copy of
the current selection must still equal `expected`. Replacement uses clipboard paste (normal editing, so the
app keeps its undo history), never UIA `ValuePattern.SetValue`. The user's clipboard is snapshotted first and
restored only if its sequence number is unchanged since our write (so a Ctrl+C during Apply is never lost).
The temporary clipboard text is marked to stay out of clipboard history and the cloud clipboard. If paste is
refused and the result is ≤ 500 characters (UIA sessions only), a Unicode-typing fallback is tried once.
Electron timeout: 8 s. Selected and generated text are never logged.

### `window.focus` (v5)

Moves keyboard focus between the writing popup and the editor that owns the captured selection. Used when the user
presses the capture shortcut again (into the popup), before Apply, and when the popup closes.

```json
{ "from": "0x10", "to": "0x20", "toPid": 1234 }
```

Result `{ "moved": true, "reason": null }`, or `moved: false` with a failure code. `toPid` is null when `to` is the popup;
the helper then uses its parent process.

- `from` must be in front now, `to` must be visible and still belong to `toPid`. Otherwise `focus-changed`.
- Exactly one of the two windows must belong to TypeEase AI. Otherwise `unsupported-application`.
- The app rules apply to the other window: `app-disabled`, `blocked-*`, `elevated-target`.
- The helper waits up to 1.2 s until the keys that can start a move are released (Ctrl, Alt, Shift, Win, Enter, Space,
  Escape, Tab, Backspace, Delete, the caret keys and the main key of the capture shortcut). If one stays down, nothing
  moves: `modifiers-held`. Other keys are ignored, because Windows can report a letter as held long after its release.
- One activation, no loop, no key press. The helper checks again after 60 ms that `to` kept the focus.

Electron timeout: 4 s. A move grants nothing else: Apply still runs every check of `text.replace`.

### `shutdown`

No params. Result `{ "stopping": true }`, then the helper exits 0.

## Notifications (helper → Electron)

### `ready`

`{ "version": "0.6.0", "pid": 1234, "protocolVersion": 5, "isElevated": false }`

### `log`

`{ "level": "debug" | "info" | "warn" | "error", "message": "...", "data": { ... } }`, written to
electron-log as `[agent] <message>`. **Never contains selected or clipboard text.**

### `selection.detected`

Sent after **Ctrl+Alt+Space**. Payload: a [capture result](#capture-result) with `trigger: "hotkey"`.

### `selection.available`

An offerable mouse selection. **Never contains text.** Electron shows the Improve button.

```json
{
  "probeId": 7,
  "gesture": "drag",
  "app": {
    "windowHandle": "0x170F6A",
    "processId": 33984,
    "processName": "Notepad.exe",
    "executablePath": "C:\\...\\Notepad.exe",
    "windowClass": "Notepad",
    "isElevated": false,
    "appName": "Notepad.exe"
  },
  "rect": { "x": 1934, "y": 195, "width": 336, "height": 50 },
  "anchor": { "x": 2264, "y": 220 },
  "confidence": "confirmed",
  "textLength": 21,
  "latencyMs": 13,
  "fingerprint": "3f1c9a0b2d7e6a45",
  "mode": "uia-auto"
}
```

- `confidence`: `confirmed` (UI Automation saw the selection) or `likely` (`clipboard-auto` app without
  TextPattern; cannot be verified before the click).
- `fingerprint`: first 8 bytes of SHA-256(window handle + text), hex. Lets Electron de-duplicate without
  the text. For `likely` events it is derived from the window and pointer position.
- Coordinates are **physical screen pixels** (Per-Monitor-V2). Electron converts with `screenToDip*`.

### `selection.probe`

One automatic-detection attempt, for the Compatibility Lab. Sent for every gesture except those over
TypeEase AI's own windows.

```json
{
  "probeId": 7,
  "gesture": "drag",
  "app": { "...": "..." },
  "mode": "uia-auto",
  "result": "rejected",
  "reason": "password-field",
  "method": "uia",
  "textLength": 21,
  "isEditable": true,
  "latencyMs": 6,
  "preview": "TypeEase sample: this",
  "timestamp": "2026-12-04T14:19:20.1+00:00"
}
```

`result`: `shown`, `rejected`, `duplicate`. `preview` (≤ 40 chars, single line) only when
`detection.includePreview` is true and never for password fields. Electron keeps the last 20 attempts
in memory; previews are shown only in development builds and never logged or persisted.

### `pointer.down`

`{ "x": 100, "y": 200, "button": "left" | "right" | "middle" }`. Used to dismiss the Improve button and,
from Stage 4, the assistant popup (outside click after a 300 ms grace period, unless pinned or dragging).

### `foreground.changed`

`{ "windowHandle": "0x1A2B", "processId": 4321 }` (WinEvent `EVENT_SYSTEM_FOREGROUND`, out of context).
Electron cancels a selection session that belongs to another window. Stage 4: the assistant popup closes
when the foreground moves away from its target window (a pinned popup stays and marks its selection as changed).

## Capture result

Returned by `selection.capture` and sent with `selection.detected`.

```json
{
  "captureId": 5,
  "status": "ok",
  "trigger": "hotkey",
  "text": "Second line stays here.\r",
  "textLength": 24,
  "method": "uia",
  "app": { "...": "..." },
  "rect": { "x": 1934, "y": 245, "width": 384, "height": 34 },
  "isEditable": true,
  "runtimeId": "7.42.1",
  "latencyMs": 5,
  "timestamp": "2026-12-04T13:26:33.3+00:00"
}
```

| Field       | Notes                                                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `status`    | `ok` or `failed`                                                                                                             |
| `trigger`   | `hotkey`, `button`, `debug`                                                                                                  |
| `text`      | Only when `ok`. Verbatim (NULs removed), 1–`maxLength` (4,000) characters.                                                   |
| `method`    | `uia` or `clipboard` (clipboard only in `clipboard-auto` apps)                                                               |
| `runtimeId` | Focused element's UIA runtime id (Stage 6; echoed back in `text.replace` to confirm the same element). Not a secret.         |
| `rect`      | Union of the selection's bounding rectangles (UIA), physical pixels                                                          |
| `failure`   | `{code, message}`. On `failed`: the reason. On `ok`: optional warning (`clipboard-restore-failed`).                          |
| `clipboard` | Clipboard method only: `{restoreStatus: "restored" \| "skipped-user-changed" \| "failed", preservedFormats, skippedFormats}` |

Fields that do not apply are omitted.

### Failure / rejection codes

| Code                                                                              | Meaning                                                                                        |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `no-selection`                                                                    | Nothing selected                                                                               |
| `selection-too-short`                                                             | Empty after trimming, or shorter than `minLength` during automatic detection                   |
| `selection-too-long`                                                              | More than `maxLength` (4,000) characters                                                       |
| `password-field`                                                                  | Password field. **No text is read, copied or previewed.**                                      |
| `read-only`                                                                       | Not editable (e.g. web page text)                                                              |
| `disabled-control`                                                                | `IsEnabled` is false (Stage 3)                                                                 |
| `unsupported-control`                                                             | Not keyboard-focusable, or not an Edit/Document control that reports itself editable (Stage 3) |
| `unsupported-application`                                                         | No UI Automation text and not allowed to use the clipboard                                     |
| `app-disabled`                                                                    | Per-app mode is `disabled` (Stage 3)                                                           |
| `hotkey-only-app`                                                                 | Per-app mode is `hotkey-only`; probes only (Stage 3)                                           |
| `blocked-terminal`, `blocked-password-manager`                                    | Security-blocked process (Stage 3)                                                             |
| `elevated-target`                                                                 | Target runs as administrator                                                                   |
| `non-text-gesture`                                                                | The drag moved/resized a window or started on a title bar, scrollbar or border (Stage 3)       |
| `gesture-not-on-selection`                                                        | Pointer released more than 48 px away from the selected text (Stage 3)                         |
| `selection-not-visible`                                                           | Selection has no visible rectangle, e.g. scrolled away (Stage 3)                               |
| `duplicate`                                                                       | Same window and text within 2 s (Stage 3)                                                      |
| `uia-timeout`, `uia-error`                                                        | UI Automation did not answer (1.5 s capture / 0.8 s probe) or failed; fail closed              |
| `clipboard-not-allowed`                                                           | Clipboard needed but the app is not `clipboard-auto`                                           |
| `modifiers-held`, `focus-changed`, `input-blocked`                                | Clipboard copy could not be performed safely                                                   |
| `clipboard-no-change`                                                             | Ctrl+C did not change the clipboard: nothing copied, **no stale text**                         |
| `clipboard-no-text`, `clipboard-busy`, `clipboard-too-large`, `clipboard-timeout` | Clipboard problems; nothing returned                                                           |
| `clipboard-restore-failed`                                                        | (Warning on `ok`.) The original clipboard could not be restored                                |
| `busy`, `no-foreground-window`, `internal-error`                                  | As named                                                                                       |

## JSON-RPC errors

| Code     | When                                                                               |
| -------- | ---------------------------------------------------------------------------------- |
| `-32700` | Line is not valid JSON (`id: null`)                                                |
| `-32600` | Not a JSON-RPC 2.0 object, bad `id`/`method`/`params`, batch array, oversized line |
| `-32601` | Unknown method (requests only)                                                     |
| `-32602` | Invalid params (strict validation, unknown properties rejected)                    |
| `-32603` | Handler failure; exception details are not sent                                    |

Responses may arrive out of order; Electron matches them by numeric `id`. Invalid input from the helper
is reported as a protocol error without echoing the line content.

## Stage 10 changes

- Popup state carries mode and tone. The validated set-mode action accepts an optional tone preset. Choosing a preset selects change-tone. More variations continues to use its own request.
- Settings updates accept apps.globalWritingMode and apps.defaultWritingModes. The latter takes a process and a mode or null. Null removes that executable’s override. Appearance uses dark, light or system.
- Native text.replace requests include the captured targetPid as well as targetWindow, sessionId, expected selection and runtimeId. The helper rejects unsafe or unverified targets. A failed clipboard restoration is reported separately from replacement outcome.
- History list accepts combined search, mode, language, app, date and pagination fields. History statistics supply distinct stored filter values. History and usage reads can reject with DATABASE_UNAVAILABLE, which the renderer displays with a retry control.

## Stage 10.5B renderer and native contracts

Stage 10.5B adds strict popup action `{ type: "content-action", sessionId, mode, subtype }`. `sessionId` is a positive integer and must match the current capture. Mode/subtype pairs are `smart-reply`: professional/friendly/short/polite/custom; `summarize`: short/detailed/key-points; `explain`: simple/detailed. Mismatched pairs, unknown fields and stale sessions are rejected. Ordinary `set-mode` cannot select these modes. They are excluded from persisted initial writing defaults.

`edit-instructions` accepts optional `customReply: boolean`; the existing bounded `custom-instructions` submission completes a Custom Reply when that session is in reply mode. Popup state adds `contentSubtype`, `customReply`, `readOnly` and phase `choose-action`. Apply is unavailable for every content action and every read-only capture. Custom Reply retains invalidate-before-focus behavior. Copy is explicit; no automatic send/Enter/compose navigation action was introduced.

Native JSON-RPC remains protocol v4 with the existing `isEditable` capture field. Only explicit hotkey UIA capture may return a safe read-only selection successfully (`isEditable: false`). Automatic probes and text replacement retain read-only rejection. Known read-only results never use clipboard fallback. Successful capture alone makes no AI request for read-only text. Password, disabled-control, app-exclusion and elevation checks remain. New content copy telemetry is metadata-only and never inserts source/result text into History.

## Stage 10.5A renderer contracts

Native protocol remains v4. No new native input or clipboard command is added. The existing trusted popup action channel validates strict `edit-instructions` and `cancel-instructions` actions with a positive sessionId, and `custom-instructions` with sessionId, instruction and an existing output-language ID. Instruction strings are trimmed, nonempty and capped at 2,000 characters. Stale session IDs are ignored. Editing invalidates Apply before focus is enabled; results require explicit Copy or recapture.

Settings updates accept the complete strict `writingStyle` object: enabled, tone, length, language, six boolean preference flags, instructions (maximum 2,000), dictionary (maximum 100 entries, each 1?80 trimmed characters, no ASCII controls). Dictionary duplicates ignore case. This passes through the existing trusted sender and Zod settings handler. No raw IPC or credentials are exposed. Popup state adds editingInstructions, customInstruction and preferredLanguage; instruction text is cleared on close/new capture.


## Stage 10.5C renderer contracts

Native JSON-RPC remains v4; no native capture, replacement or clipboard command changed. Settings remain v5. ProviderId now accepts xai through the existing trusted settings/provider handlers. Keys use the existing encrypted SecretStore and renderer-safe masked status; no raw-key read channel was added.

The strict popup action is { type: "transliterate", sessionId, direction }. sessionId is a positive integer matching the current capture. direction is exactly "hi-latin-to-deva" or "hi-deva-to-latin". Unknown fields and directions fail schema validation; stale sessions, applying sessions and invalid input lengths do not generate. Ordinary set-mode cannot bypass direction selection. Popup state adds transliterationDirection, initialized and reset to null. AI requests carry it only in transliterate mode.

Changing direction cancels pending work, clears old output/alternatives and generates using the original captured source. The explicit direction controls target script/language and cache identity. Rewrite variations and output-language actions are unavailable in this mode; other modes keep them. Apply uses the existing controller and native checks. Read-only or focus-invalidated captures cannot Apply, including forged renderer actions. Copy remains explicit. Direction selection does not focus the source application or send text automatically.

## Stage 10.5D: main-window voice IPC

Historical Stage D contract. D.1 below adds a separate background boundary and helper methods; manual channels remain foreground guarded. The registered shortcut now invokes background PTT instead of voice:open.

These channels belong only to the main-window preload. The existing top-frame/sender/origin guard applies before dispatch. Native JSON-RPC remains v4; no voice insertion or recording command was added to the helper.

| Channel | Contract |
| --- | --- |
| voice:arm | No audio payload; requires a focused visible main window and enabled voice. Cancels prior session and returns a new UUID. Arms permission for 15 seconds; never starts media itself. |
| voice:transcribe | Strict object: session UUID, Uint8Array audio of 64 bytes through 8 MB, duration 200 through 121,000 ms. Foreground visibility required; main validates WebM header and session. No renderer endpoint/provider override. Returns ok/text or a safe error. Owned audio cleared after use/rejection. |
| voice:improve | Strict object: session UUID, one of original/improve/professional/friendly/concise/custom, instruction at most 2,000 characters. Stage E.2 output enum: preserve/en/hi/hinglish/ur/gu/bn/pa/ta/ar/fr/es. Custom requires nonempty instructions. Uses main-owned original and existing AIService. Foreground visibility required. |
| voice:cancel | Aborts session and clears main-owned review. No clipboard or target action. |
| voice:copy | Exactly original or result, never renderer-supplied text. Copies only existing main-owned review through the helper after explicit UI action. Returns boolean; failure does not insert or send. |
| voice:shortcut-status | Returns Disabled, Active or a conflict/registration explanation. |
| voice:open | Main-to-renderer event: opens drawer; never records. |
| voice:suspend | Main-to-renderer event after blur/hide: release media, invalidate pending work, retain completed review. |

Permission check and request handlers allow only an armed, enabled, visible/focused main window's exact webContents and URL. Request handling also enforces the main frame and only audio media. Video, other permissions and auxiliary windows are denied. Stale session results cannot replace current review. Each operation has a 60-second AbortSignal timeout. Optional writing can be retried without another audio upload; transcription never automatically retries or changes provider. No raw provider response, key or audio is returned in errors. Settings use the existing trusted settings channel and strict additive voice schema. See Stage 10.5D (local historical record `STAGE-10.5D.md`).

## Stage 10.5D.1: background voice boundary

Only the dedicated voice preload has these channels. Every request requires the exact overlay webContents object, main frame, expected URL and current URL. The main-window preload cannot invoke them. Renderer payloads cannot start a session or supply text for insertion/Copy.

| Channel | Contract |
| --- | --- |
| voice-ptt:state | No arguments; main-owned PttState snapshot. Also the main-to-overlay state event. |
| voice-ptt:report | Strict discriminated union: listening/session UUID; audio/session UUID/Uint8Array/duration using VoiceAudio bounds; error/session UUID/reason permission, device, recording or empty. Main checks phase and UUID and zeros rejected audio. |
| voice-ptt:cancel | No arguments; abort, clear and hide. |
| voice-ptt:copy | No arguments; explicit copy of completed main-owned text only. No active recording/insertion may copy. |

Additive helper JSON-RPC v4 methods: voice.begin takes a strict session UUID, Control+Alt+[A-Z] shortcut and autoInsert boolean, returning ok/reason/insertable/physical rect. voice.cancel takes session UUID and returns ok; cancellation invalidates queued insertion before waiting for its lock. voice.insert takes session UUID and main-owned text (1–12,000 characters, no NUL), returning inserted/reason. Only a released, authorized, unexpired native session with unchanged target can insert. voice.phase notifications contain strict session UUID, released/cancelled phase and bounded reason. Main validates native results and ignores stale notifications. The renderer never receives target text snapshots, native handles or keys.

Settings v5 gains additive voice.showOverlay=true (capture stays visible regardless), autoInsert=false, feedbackSound=false and instruction="". New shortcut default is Control+Alt+P; saved shortcuts and an empty disabled shortcut survive parsing. Permission is granted only while preparing an enabled, main-owned session in the visible trusted overlay, never based on renderer intent alone. See Stage D.1 (local historical record `STAGE-10.5D.1.md`).

## Stage 10.5E voice updates

Protocol remains v4. Existing voice.begin has unchanged fields (UUID session, shortcut, autoInsert). The helper accepts Control+Space and Control+F9/F10/F11, plus saved Control+Alt+letter bindings for migration. New settings assignments are restricted to approved two-key bindings in applySettingsUpdate; legacy settings remain readable. holdMs is main-owned settings state, bounded200-350ms, never renderer-provided recording authority. Third-key/injected input invalidates the native session through the existing cancelled event. Hook failure, target validation failure or unexpected modifiers reject begin without microphone access. Existing trusted sender/frame/URL and insertion-text ownership checks remain.

## Stage 10.5E.1 contract notes

8 December follow-up: no wire changes. `voice.begin` may now return `insertable: true` for a UIA-safe modern Notepad RichEditD2DPT target whose bounded text/caret snapshot succeeds. The helper retains all insertion and clipboard checks and verifies the result in the control's paragraph coordinate space. Overlay focus eligibility changes only for terminal states; the existing trusted, payload-free `voice-ptt:cancel` still cancels the session and hides the window.

No method, payload, settings version or protocol version changed. Main overlaps the deliberate hold with native target validation; preparation still requires both checks. Release/repress and injected/third-key invalidation use native session-local monotonic flags, never IPC key events. A release during validation rejects begin; a release after begin uses the existing `voice.phase` event. No renderer or helper payload can reduce the main-owned hold threshold. Unsupported but UIA-safe targets return the existing `insertable: false`; main presents “Cannot verify safe insertion. Use Copy.” when automatic insertion was requested. Clipboard, stale-session and trusted-sender checks remain intact.

## Stage 10.5E.2 language contract

No new channel or native wire change. Settings v5 expands existing `voice.language` to auto/en/hi/mixed/ur/ar/fr/es/de/ta and `voice.output` to preserve/en/hi/hinglish/ur/gu/bn/pa/ta/ar/fr/es. The same strict output schema validates manual `voice:improve`. Existing defaults and saved values survive. Unknown codes remain rejected. Main-only `GenerateRequest.voiceTransform` is not a renderer-granted capability or native payload.

PTT reads the shared saved preference in its existing session snapshot; settings changes cancel stale work. After transcription it converts whenever output is explicit, including Original mode. Known-invalid output cannot reach `voice.insert`; the review state offers original Copy and says “Output failed. Copy original.” Manual conversion retains original Copy and retry controls. Trusted frame/origin/sender checks, main-owned text, cancellation and clipboard ownership remain intact. Transcription requests use only the spoken hint; output conversion uses the independently configured writing route. Neither request accepts a renderer endpoint override.

## Stage 11 distribution IPC

Native protocol remains v4 and settings remain v5. The trusted main-window preload adds distribution.startupStatus(), distribution.updateState() and distribution.updateAction(action). Actions are a Zod enum: check, download, cancel, install. Read requests reject payloads. Sender, exact top frame and origin checks apply before service calls. No channel accepts feed URLs, publisher names, installer paths, filesystem access or raw updater events. update:changed carries a bounded application-owned status/progress object; installer verification and restart authority stay in main.

Shutdown denies new IPC work while waiting for pending native writes, then closes storage. Startup status reflects the Windows registration query, including the user's Windows Startup Apps switch, rather than assuming the stored preference was applied.

## Stage 15H

Diagnostic voice target replies may include an adapter label (none, native-edit, notepad-rich-edit, uia-text, hosted-uia-text or word-nativeom). This optional field grants no authority. An insertion reply with inserted=false and reason editor-limits means the helper rejected capacity or control constraints. Retain review and do not retry automatically.

## Stage 15K.1B

The popup action channel gains `cancel` (stop the running request) and its state gains `keyboard`, `keyboardHint`, `slow`,
`alternativesSlow` and `shortText`. The popup cannot name a window: main passes the handles of the captured editor and of
its own popup to `window.focus`.

## Stage 15K.1A

No helper protocol change. Main and renderer only:

| Channel | Contract |
| --- | --- |
| history:copy | Strict object: entry UUID and `original` or `result`. The preload sends it only during a user action. Main needs a focused, visible window, reads the stored text itself and copies it through the helper. Returns a boolean. |
| voice:transcribe | A clip that arrives after the window lost focus is kept in main memory and not sent. The answer then contains `recovery`. |
| voice:retry | Strict object: session UUID and `confirmCharge`. Sends the kept clip once. Without the confirmation nothing is sent when an earlier request may have been billed. |
| voice:recovery | No arguments. Session, length, `held`, `uncertain`, wait time and expiry of the kept clip, or null. Never audio. |
| voice:suspend | Now carries a reason: `focus` keeps the clip, `discard` erases it. |
| voice-ptt:report | `error` may add `fault`, `listening` may add `restarts`. Both are fixed codes or counts for diagnostics. |
| selection:copy | Development builds only. Copies the text shown in the selection debug screen. |
