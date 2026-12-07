# Native helper IPC protocol

Contract between the Electron main process and `TypeEase.Agent.exe`. **Protocol version 4** (Stage 6).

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

**Stage 7 made no change to this protocol** — it stays at version 4. Multi-provider AI is entirely a
main-process concern: the new `ai:*` IPC is renderer ↔ main (see `docs/architecture.md` → Stage 7 and
`src/shared/types/channels.ts`), and provider API calls go from the main process directly to each provider's
HTTPS endpoint. The native helper neither knows nor cares which AI provider is active.

Electron refuses a helper whose `ready.protocolVersion` differs from its own.

## Lifecycle

```
Electron                                   TypeEase.Agent.exe --parent-pid <electron pid>
   │ spawn (windowsHide, piped stdio)  ─────▶ message-only window + message loop
   │ ◀───────────── notification  ready {version, pid, protocolVersion: 4, isElevated}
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
| `detection.minLength`      | 1–100 characters (after trimming)                                                                                                                            |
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

### `shutdown`

No params. Result `{ "stopping": true }`, then the helper exits 0.

## Notifications (helper → Electron)

### `ready`

`{ "version": "0.6.0", "pid": 1234, "protocolVersion": 4, "isElevated": false }`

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
| `text`      | Only when `ok`. Verbatim (NULs removed), `minLength`–`maxLength` (4,000) characters.                                         |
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
| `selection-too-short`                                                             | Fewer than `minLength` characters (Stage 3)                                                    |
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
