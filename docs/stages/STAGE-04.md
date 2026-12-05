# Stage 4: Floating AI assistant popup (mock AI)

**Status:** Complete, verified on Windows 11 on 2026-12-04 (see "Open items").

## Goal

Select text → click the existing **Improve** button (or press Ctrl+Alt+Space) → a floating assistant
opens next to the selection without taking focus → a **mock** AI streams an improved version. The user
can switch modes and variations, choose an output language, compare changes, pin, drag and copy.

Out of scope and **not** implemented: real AI calls (OpenAI or others), API keys, real language detection
or translation, real variations, Apply / text replacement (the button is disabled, "Available in Stage 6"),
SQLite, subscriptions, backend proxy.

## What changed

### Native helper (TypeEase.Agent 0.4.0, protocol v3)

| Change                            | Details                                                                                                                          |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `clipboard.copy` request          | `{ text }` (1–100,000 chars, strict params) → `CF_UNICODETEXT`; runs on the capture worker. Used only by the popup's Copy button |
| `ClipboardVault.WriteUnicodeText` | Opens the clipboard with the helper's owner window, empties it and writes the text                                               |
| Protocol version 3, agent 0.4.0   | Electron refuses a helper with a different protocol version                                                                      |

### Electron

| File                                                     | Role                                                                                                                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/windows/popup-window.ts`                       | Single pre-warmed popup window: `focusable: false`, `showInactive`, frameless, transparent, `skipTaskbar`, always on top (`pop-up-menu`)                                  |
| `src/main/windows/positioning.ts`                        | Pure placement in physical pixels: below the selection (8 px), left edge at the selection start, flip above, work-area clamp (8 px), per-monitor scale, mouse-up fallback |
| `src/main/popup/popup-controller.ts`                     | Owns `PopupState`, runs the provider with `AbortController`, refresh in place, dismiss, pin, drag, resize, copy                                                           |
| `src/main/popup/dismiss-policy.ts`                       | Outside click (300 ms grace; not when pinned, dragging or inside), foreground change (close, or "Selection changed" when pinned)                                          |
| `src/main/ai/types.ts`, `providers/mock-provider.ts`     | `AIProvider` interface (streaming events, cancellation); `MockAIProvider`: deterministic output, 380–650 ms first token, 1–3-word chunks                                  |
| `src/main/ai/providers/mock-data.ts`, `language-hint.ts` | Curated demo examples (English, Hinglish, Hindi, the sample sentence) with per-mode outputs and translations; rule-based fallback; script/keyword language hint (mock)    |
| `src/shared/popup/` (`types.ts`, `state.ts`, `diff.ts`)  | State and strict action schema, pure reducer, word diff (LCS) for Show changes                                                                                            |
| `src/shared/ai/types.ts`                                 | Modes, variations, languages, output-language resolution                                                                                                                  |
| `src/preload/popup.ts`                                   | `window.typeEasePopup { onState, send }`; single file, literal channels (`popup:state`, `popup:action`)                                                                   |
| `src/renderer/popup/`                                    | The popup UI (own Vite entry and strict CSP)                                                                                                                              |
| `selection-coordinator.ts`                               | Button click / hotkey → capture → popup; forwards `pointer.down` / `foreground.changed`; Retry re-captures                                                                |
| `helper-supervisor.ts`, `protocol.ts`                    | `copyText()` and the v3 schema                                                                                                                                            |

### Popup UI

- Card 380 px wide, 180–380 px tall (follows the content with a 160 ms ease), radius 12, surface-2 at
  97 %, 1 px strong border, shadow `0 12px 32px rgba(0,0,0,.45)`.
- Header (32 px, drag handle): logo, "TypeEase AI", detected-language badge (mock), Pin, Close.
- Mode tabs: Improve, Fix Grammar, Professional, Friendly.
- Result: up to 200 px with internal scroll and a bottom fade, selectable, `dir="auto"`, `lang="hi"` for
  Hindi output. Loading: three shimmering lines (1.2 s) with "Improving in English…". Streaming: blinking caret.
- Variation chips Simple / Polite / Concise / Natural (click again to turn off), "More variations"
  (disabled, tooltip), **Show changes** (green additions, red struck-through removals).
- Footer (44 px): output language (custom non-focusing listbox, default "Same as input"), **Copy**
  (→ "Copied", closes after 650 ms), **Apply** disabled with the tooltip "Available in Stage 6".
- States: hidden, loading, streaming, result, error (icon, message, Retry, Open TypeEase AI, Dismiss),
  too short (< 3 words or < 12 characters), too long (> 4,000 characters), selection changed (Copy only).
- Motion: open 140 ms fade + 4 px slide + scale 0.98 → 1; close 100 ms fade; height 160 ms. Disabled by the
  Reduce motion setting and by `prefers-reduced-motion`.

## Decisions and deviations

| Topic                         | Decision                                                                                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Non-activating window         | `focusable: false` + `showInactive()` worked; no fallback to a focusable window was needed. Consequence: the popup has no keyboard access (and, as required, no global Escape)                   |
| Copy                          | Through the helper (`clipboard.copy`), not Electron's clipboard module, so all clipboard access stays in one place (no second clipboard manager)                                                 |
| New selection while open      | An unpinned popup closes on the mouse-down that starts the new selection (outside click); the new selection gets its own button. Refresh in place applies to pinned popups and to Ctrl+Alt+Space |
| User-moved popup              | Keeps its position across refreshes until it closes                                                                                                                                              |
| Pause / disable               | Disable closes the popup. Pause only stops new detection; an open popup stays usable                                                                                                             |
| Acrylic                       | Not used: the backdrop covers the whole transparent rectangular window, including the shadow insets (see `docs/architecture.md`)                                                                 |
| Mock language and translation | Script/keyword heuristic labelled as mock. Translations exist only for the curated examples; other text shows the note "Mock preview: translation … arrives with real AI in Stage 5"             |
| Error state test hook         | In development builds only, a selection containing `#mockerror` makes the mock fail. Packaged builds ignore it                                                                                   |

## Privacy

- Selected text and results live in main-process memory only for the open popup. They are sent to the
  popup renderer (needed to display them), never logged, never persisted.
- Opening the popup never reads or writes the clipboard. Copy writes only the result, only on a click.
- No network access: the AI and popup modules contain no network code; the CSP blocks remote connections.
- Verified: 0 occurrences of 10 test strings in logs, settings and the test profile.

## Verification

### Automated

| Check                                                   | Result                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dotnet build` (warnings as errors) / `dotnet test`     | Pass, **109** xUnit tests (+ `clipboard.copy` params, `WriteUnicodeText` round trip on the real clipboard, which is snapshotted and restored)                                                                                                                                                                                                                                                                                                       |
| `npm run typecheck` / `lint` / `format:check` / `build` | Pass                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `npm test`                                              | Pass, **141** Vitest tests (+67): positioning (edges, flip, taskbar, clamps, 100/125/150/200 %, mixed DPI, negative coordinates, resize), mock provider (outputs, determinism, streaming, latency, cancellation, error hook), language hint, reducer transitions, diff, dismiss policy, action schema, controller (stream, copy, cancel, refresh, outside click, pin, Alt+Tab, too short, error/retry, resize, drag, reduced motion), popup preload |

### Manual (real apps, real input)

See the Stage 4 section of `docs/compatibility-matrix.md`. Summary: Notepad (100 % monitor), Chrome
textarea and Word 2010 (125 % monitor) open the popup next to the selection without taking focus; every
control was clicked with the real mouse while the target app kept the foreground; Copy put the result on
the clipboard; typing immediately afterwards went into the target app.

### Bugs found and fixed during verification

1. **Improve button never came back after the first popup.** The coordinator marked the button busy
   during the capture and then hid it; `busy` stayed set, so every later selection was refused. Hiding the
   button now clears it.
2. The card measured its own (shrunken) height and stayed at 180 px, clipping the footer. The content no
   longer shrinks inside the card.
3. "Show changes" wrapped onto two lines; chips and toggle no longer wrap.
4. Switching mode during streaming kept the old text visible until the new first token. Every generation
   now starts in the loading state immediately.
5. A pinned popup the user had dragged aside jumped back to the next selection on refresh. It now stays.

## Open items

- Not verified on real hardware: 150 % / 200 % monitors, monitors left of or above the primary
  (negative coordinates), dragging across monitors. Covered by unit tests only.
- An unpinned popup stays open while the user types in the target app (there is no keyboard hook, by
  design); it closes on the next click, Alt+Tab or selection.
- A selection taller than the free space on a small monitor (e.g. 768 px high) can be partly covered,
  because the popup is clamped to the work area.
- Word 2010 reports no selection rectangle; the popup anchors at the mouse-up point.
- Not tested: Edge, Outlook, WhatsApp, Teams, Microsoft 365 Office, high-contrast mode, screen readers.
- Still pending from earlier stages: Electron 31 → current upgrade; button window 24 px taller than the pill.
