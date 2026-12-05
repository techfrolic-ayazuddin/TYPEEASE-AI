# Stage 2: Native helper, IPC and selection capture

**Status:** Complete, verified on Windows 11 on 2026-12-04, with the open items listed at the end.

## Scope

1. A native C# (.NET 10) helper, `TypeEase.Agent.exe`, supervised by Electron.
2. JSON-RPC 2.0 over stdin/stdout between the Electron main process and the helper.
3. Selection capture with **Ctrl+Alt+Space** (`RegisterHotKey`, no keyboard hook): UI Automation first,
   then a safe clipboard fallback.
4. A developer-only **Selection Debug** panel.

### Scope change requested during Stage 2

While Stage 2 was being built, the product owner asked for a ChatGPT-style contextual button:
_select text with the mouse → a small "Improve" button appears next to it (hover: "Improve with
TypeEase AI") → click to capture; no AI runs; keep Ctrl+Alt+Space as a fallback._ The original
Stage 2 prompt had reserved automatic mouse-selection detection for Stage 3 and floating UI for
Stage 4. On that explicit instruction the following moved into Stage 2:

- A **low-level mouse hook** (`WH_MOUSE_LL`) in the helper. It observes only button events and screen
  coordinates, never keys or content.
- The floating **Improve button** window. It is a single button; the Stage 4 popup (AI actions,
  suggestions, replacement) is still not implemented.

Still **not** implemented: OpenAI/AI processing, language detection, translation, text replacement or
apply, writing variations, SQLite history, the Stage 4 popup UI.

## Architecture

```
native/TypeEase.Agent/                   .NET 10, net10.0-windows, WinExe (no window), PerMonitorV2
  src/TypeEase.Agent/
    Program.cs, AgentHost.cs             entry, composition root, lifecycle, parent watchdog
    Windowing/MessageWindow.cs           HWND_MESSAGE window + message loop (hotkey, clipboard owner)
    Ipc/                                 JsonRpcParser, JsonRpcServer (writer thread), ParamsReader, Messages
    Hooks/HotkeyService.cs, HotkeyParser RegisterHotKey on the window thread
    Hooks/MouseSelectionWatcher.cs       WH_MOUSE_LL: gestures + pointer presses only
    Hooks/GestureTracker.cs              pure drag / double / triple-click detection
    Selection/SelectionReader.cs         foreground app → UIA → safe fallback → validation
    Selection/UiaSelectionProvider.cs    FlaUI.UIA3 on a dedicated MTA thread, 1.5 s timeout
    Selection/ClipboardSelectionProvider snapshot → Ctrl+C → sequence check → read → restore
    Selection/SelectionFilter.cs         final validation (password, read-only, empty, length)
    Selection/CaptureWorker.cs           one capture at a time, coalesced probes
    Clipboard/ClipboardVault.cs          Win32 clipboard snapshot/restore (+ SynthesisPlan, DibNormalizer)
    Apps/AppIdentity.cs                  HWND, PID, exe path, class, elevation (token)
    Input/KeyboardInput.cs               SendInput Ctrl+C, modifier release wait
    NativeMethods.txt                    CsWin32 API list
  tests/TypeEase.Agent.Tests/            xUnit (77 tests)

src/main/helper/                         protocol.ts, rpc-client.ts, helper-supervisor.ts, helper-paths.ts
src/main/selection/                      selection-service.ts, placement.ts
src/main/windows/selection-button-window.ts
src/preload/selection-button.ts          minimal preload for the button window
src/renderer/selection-button/           the Improve pill
src/renderer/main/screens/selection-debug/
```

Threads in the helper: **main** (message loop: WM_HOTKEY, mouse hook, clipboard owner), **stdin
reader**, **rpc-writer** (the only stdout writer), **capture-worker**, **uia-worker** (MTA; replaced if
it hangs). UI Automation never runs on the message loop.

### Capture pipeline

1. `AppIdentity` of the foreground window (elevated targets are refused).
2. UI Automation: focused element → password? → TextPattern on it or up to 3 ancestors →
   read-only? → `GetSelection()` → text and `GetBoundingRectangles()`.
3. The clipboard fallback runs only if UIA **proved** the focused control is a non-password text control
   without TextPattern, the app is allow-listed, and the strategy permits it. A UIA timeout or error
   **fails closed**.
4. Clipboard fallback: wait for modifiers to be released → snapshot all preservable formats (bounded,
   1.5 s) → `SendInput` Ctrl+C → require `GetClipboardSequenceNumber` to change (never stale text) →
   settle → read CF_UNICODETEXT → restore only if the sequence number is unchanged since our copy
   (never overwrite something the user copied meanwhile).
5. `SelectionFilter` (password / read-only / empty / > 100k chars).

### Floating Improve button

The helper's mouse hook reports a drag or double/triple click → after 120 ms the capture worker
**probes** with UIA only (no clipboard) → `selection.available` (no text) → Electron shows a
**non-activating** (`focusable: false`, `showInactive`) always-on-top window below the selection. The
target app keeps focus and its selection. The window always matches the pill's width (the renderer
reports it), so there is no invisible click-blocking area beside it. A click → `selection.capture` →
"✓ Captured" → hide. Dismissed by clicking elsewhere (`pointer.down`) or after 12 s. It can be turned
off in Settings → General → Text selection.

## Settings added

`selection.showButton` (default on) and `selection.hotkeyEnabled` (default on). Settings → Shortcuts
shows the live registration status of Ctrl+Alt+Space; the Dashboard shows the helper state.

## Commands

```sh
npm run native:build   # dotnet publish → resources/native/TypeEase.Agent.exe (runs automatically before npm run dev)
npm run native:test    # dotnet test (xUnit)
npm run test:all       # Vitest + xUnit
```

`dotnet build` / `dotnet test` also work directly on `native/TypeEase.Agent/TypeEase.Agent.sln`.
Publishing uses a **relative** `PublishDir` because MSBuild's publish copy transform breaks on paths that
contain an apostrophe (this checkout lives under `D:\Project's\...`).

## Verification

### Automated

| Check                                                  | Result                                                                                                                                                                                                                                    |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dotnet build` (warnings as errors)                    | Pass                                                                                                                                                                                                                                      |
| `dotnet test` (xUnit)                                  | **77 passed**: JSON-RPC parsing and formatting, params validation, hotkey parsing, selection filter, gestures, clipboard policy, real-clipboard round-trips (text, HTML, DIB, PNG, CF_BITMAP pixel-exact, empty, user-changed, oversized) |
| `npm run typecheck` / `npm run lint` / `npm run build` | Pass                                                                                                                                                                                                                                      |
| `npm test` (Vitest)                                    | **57 passed** (9 files): RPC client framing/timeouts/malformed input, protocol schemas, supervisor backoff and paths, button placement, settings, IPC contract (incl. preload single-file guard)                                          |

### Manual (real Windows apps, real input; see docs/compatibility-matrix.md)

| Test                                                                      | Result                                                              |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Helper starts and connects; `Ctrl+Alt+Space` registers                    | ✅                                                                  |
| JSON-RPC: ping, config, malformed JSON, unknown method/params, batch, EOF | ✅ (pipe smoke test)                                                |
| Notepad: drag → Improve button → click → captured (UIA)                   | ✅ focus and selection preserved                                    |
| Notepad: keyboard selection + Ctrl+Alt+Space                              | ✅                                                                  |
| Chrome textarea: drag → button → captured (UIA)                           | ✅                                                                  |
| Chrome text input + Ctrl+Alt+Space                                        | ✅                                                                  |
| Chrome password field (double-click and hotkey)                           | ✅ no button, `password-field`, no text                             |
| Word 2010: drag → button → captured (clipboard fallback)                  | ✅ (1 of 2 attempts showed no button)                               |
| Word 2010 + Ctrl+Alt+Space                                                | ✅                                                                  |
| Clipboard image + HTML + text preserved across capture                    | ✅ pixel-exact after fix                                            |
| Hotkey already registered by another process                              | ✅ clear `already-registered` error                                 |
| Kill TypeEase.Agent.exe (`taskkill /F`)                                   | ✅ restarted and reconnected in **1.3 s**, hotkey re-registered     |
| Hard-kill Electron                                                        | ✅ helper exited by itself within 2 s (parent watchdog / stdin EOF) |
| Quit TypeEase AI                                                          | ✅ helper stopped with code 0 before exit; 0 processes left         |
| Captured text absent from persistent logs                                 | ✅ 0 occurrences of 7 test strings incl. the password               |
| Stage 1 screens, tray, single instance                                    | ✅ unchanged; app ran throughout tests                              |

### Bugs found and fixed during verification

1. **Both preloads broke** when a second preload was added: Rollup moved the shared `channels.ts` into a
   chunk that a sandboxed preload cannot load (the app went blank again). The button preload is now
   self-contained; a unit test enforces it.
2. **Image corruption** in the clipboard fallback (3-pixel shift through CF_BITMAP). Fixed in
   `ClipboardVault` (`SynthesisPlan`, `DibNormalizer`); regression test added.
3. **First button appearance after start-up was not clickable** (Chromium kept a stale 27 px viewport
   after Windows resized the never-shown popup). Bounds are re-applied after `showInactive()`.
4. Hover detection through `setIgnoreMouseEvents({forward:true})` did not work reliably. Replaced by a
   window that always matches the pill's width.
5. An invalid `config.update` accelerator unregistered a working hotkey. It is now validated first.

## Known limitations / follow-ups

- The button window is 64 px tall on Windows although the pill is 40 px (Windows keeps a minimum popup
  height). The unrendered 24 px strip below the pill only dismisses the button when clicked.
- Apps without UIA TextPattern (Word 2010) get the button with `likely` confidence: it can appear after a
  drag that selected nothing; clicking then reports "nothing selected" and leaves the clipboard untouched.
- Keyboard-only selections never show the button (by design); Ctrl+Alt+Space covers them.
- During clipboard capture, the app's own copy still lands in Windows clipboard history (Win+V); the
  restored original is excluded from history to avoid duplicates.
- The helper is framework-dependent: it needs the **.NET 10 Desktop Runtime** (FlaUI depends on Windows
  Forms). Decide self-contained vs runtime prerequisite before the first installer.
- Not yet tested: Microsoft 365 Word, Edge, Firefox, Outlook, elevated apps (see the compatibility matrix).
- Still pending from Stage 1: toolchain upgrade (Electron 31 → current).
