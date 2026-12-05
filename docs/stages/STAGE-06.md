# Stage 6: Apply — clipboard-safe text replacement

**Status:** Complete, verified on Windows 11 on 2026-12-04 with the MockAIProvider (deterministic results).
The AI provider is independent of Apply, so the mock was used for Apply verification (as the Stage 6
preflight allows); no OpenAI key was available for a combined live-AI + Apply run.

## Goal

In the floating popup's Result state, **Apply** replaces the originally selected text in the target app
with the AI result — safely. Every safety check and the actual replacement run in the native helper; the
renderer never calls Windows APIs. The target app keeps its own undo (Ctrl+Z restores the original), and
the user's clipboard is preserved.

Out of scope (later stages): AI variations / "More variations" (Stage 7), SQLite writing history (Stage 9),
subscriptions, accounts, backend proxy, the application allow-list (final stage).

## What changed

### Native helper (TypeEase.Agent 0.6.0, protocol v4)

| File                                                 | Role                                                                                                                                                                                                                                   |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Replace/TextReplacer.cs`                            | Orchestrates Apply on the capture worker: verify target → element → selection, then replace by paste (or the typing fallback), snapshot/restore the clipboard, confirm when possible. Fail-closed.                                     |
| `Replace/InputSimulator.cs`                          | Facade over `KeyboardInput`: release modifiers, paste, bounded Unicode typing, spin-wait.                                                                                                                                              |
| `Input/KeyboardInput.cs`                             | Added `SendPaste` (Ctrl+V) and `TypeUnicode` (KEYEVENTF_UNICODE, surrogate-aware, newline → Enter, batched).                                                                                                                           |
| `Clipboard/ClipboardVault.cs`                        | Added `WriteReplacementText` (CRLF-normalised text + `ExcludeClipboardContentFromMonitorProcessing`, `CanIncludeInClipboardHistory=0`, `CanUploadToCloudClipboard=0`; returns the post-write sequence number) and `NormalizeNewlines`. |
| `Selection/UiaSelectionProvider.cs`                  | Reads the focused element's **runtime id** and, on request, the caret **context before the selection** (to confirm a paste landed).                                                                                                    |
| `Ipc/Messages.cs`, `ParamsReader.cs`, `AgentHost.cs` | `text.replace` method, strict params, handler on the capture worker. `selection.detected` carries `runtimeId`. Protocol v4, version 0.6.0.                                                                                             |

### Electron

| File                                                  | Role                                                                                                                                                                                                |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/selection/apply-flow.ts`                    | Builds the `text.replace` request from the stored capture (never the renderer), keeps the selection's edge newlines, records in-memory outcome counts, logs outcomes/lengths only.                  |
| `src/main/popup/popup-controller.ts`                  | `apply()`: duplicate-click guard, ≥160 ms Applying indicator, maps the helper outcome to Applied / blocked / failed, auto-copies on an outright failure, shows the undo hint and closes on success. |
| `src/main/helper/protocol.ts`, `helper-supervisor.ts` | Protocol v4, `TextReplaceResult`/`TextReplaceRequest`, `replaceText()`.                                                                                                                             |
| `src/shared/popup/{types,state}.ts`                   | `apply` action; `applyStatus`/`applyMessage`; reducer events `apply-started`/`applied`/`apply-blocked`/`apply-failed`; reset on a new generation.                                                   |
| `src/renderer/popup/PopupApp.tsx`                     | Apply is an enabled primary button (Applying spinner, Applied check); an "Applied · press Ctrl+Z to undo" row; a blocked/failed banner with "Use Copy instead".                                     |

### Pre-apply verification (all in the helper, fail-closed)

1. **Target window** — the captured HWND must still be the foreground window (else `target-changed`).
2. **Elevated target** — refused (`elevated-target`).
3. **Focused element** — must be a non-password, enabled text control in the same process; the UIA runtime
   id is compared with the captured one when both are known (else `selection-changed`/`unsupported`).
4. **Selection** — UIA captures: the current selection text must still equal the captured text. Clipboard
   captures (e.g. Word 2010, no TextPattern): a fresh Ctrl+C of the current selection must still equal it.
   Any mismatch → `selection-changed`. If it cannot be confirmed, Apply fails closed.

### Replacement

- **Normal editing only.** Clipboard paste (Ctrl+V), or — if paste is refused and the result is ≤ 500
  characters on a UIA session — one Unicode-typing pass. Never UIA `ValuePattern.SetValue` (it would
  overwrite the whole control and clear undo). So the app keeps its own undo history.
- **Clipboard-safe.** Snapshot the user's clipboard (all preservable formats, as in the Stage 2–3 capture
  fallback) → write the replacement text, marked out of clipboard history / cloud / monitors → paste →
  restore the snapshot **only if the clipboard sequence number is unchanged since our write**. If the user
  pressed Ctrl+C during Apply, their new content is left untouched (`clipboardRestore: skipped-user-changed`).
- **Line endings.** The replacement is CRLF-normalised for the clipboard; the selection's leading/trailing
  line breaks are preserved so replacing a whole line does not merge it with the next.
- **Confirmation.** On UIA sessions the caret context is re-read to confirm the paste landed; if it did not
  and typing is allowed, the fallback runs. If a confirmable paste did not land → `failed` (the popup copies
  instead). On clipboard sessions the paste is trusted (as the capture fallback is).

## Privacy

- Selected and generated text are never written to logs. The helper logs the outcome, method, clipboard
  restore status, reason code and lengths only; main logs the same plus the process name.
- Apply usage counts (applied / selection-changed / … ) live in memory for the session only. No persistence.
- The replacement text on the clipboard is temporary and excluded from Win+V history and the cloud clipboard.

## Verification

### Automated

| Check                                                   | Result                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dotnet build` (warnings as errors) / `dotnet test`     | Pass, **129** xUnit (+20): `text.replace` params validation, CRLF normalisation, `WriteReplacementText` round-trip + history/cloud exclusion markers, clipboard restore after Apply, and the **clipboard race** (a user copy mid-Apply is not overwritten).                                                                                    |
| `npm run typecheck` / `lint` / `format:check` / `build` | Pass                                                                                                                                                                                                                                                                                                                                           |
| `npm test`                                              | Pass, **265** Vitest (+15): apply-flow (request building, edge-newline preservation, fail-closed, in-memory counts, no text in logs), controller apply (applied→undo→close, duplicate-click guard, blocked states with no auto-copy, failed→auto-copy, reset on mode change, not before a result), reducer transitions, `apply` action schema. |

### Real app (MockAIProvider, real mouse/keyboard)

| App                        | Capture method | Apply    | Clipboard restore | Undo (Ctrl+Z)        | Focus kept |
| -------------------------- | -------------- | -------- | ----------------- | -------------------- | ---------- |
| Windows Notepad            | UIA            | ✅ paste | ✅ restored       | ✅ restores original | ✅         |
| Google Chrome `<textarea>` | UIA            | ✅ paste | ✅ restored       | ✅ restores original | ✅         |
| Microsoft Word 2010        | clipboard      | ✅ paste | ✅ restored       | ✅ restores original | ✅         |

Safety states verified in the real app (Notepad):

- **Selection changed** (selection collapsed before Apply) → `selection-changed`; popup shows
  "Selection changed in the app. Use Copy instead."; the document was not changed.
- **Target changed** (foreground switched to another window) → `target-changed`; "Target app is no longer
  active. Use Copy instead."; not changed.

**Apply attempts:** Apply was verified end-to-end (replace + clipboard-restore + target focus kept + the app's own Ctrl+Z undo) in all three Tier-1 apps above: Notepad (UIA), Chrome textarea (UIA) and Word 2010 (clipboard). Additionally an automated Notepad loop drove dozens more successful `applied` outcomes (the native log recorded ~100 `applied` across the session), but those were not each individually undo-verified and an uncontrolled loop merged lines in the scratch doc through missing undos, so **a full, individually-verified 20/20 run was not completed** (the run was stopped). No Apply produced an incorrect replacement into the wrong target; the only non-`applied` outcomes were the two deliberate safety blocks. The clipboard race, Windows-history exclusion, elevated rejection,
unsupported/password/read-only rejection, line-ending handling and the Unicode fallback are covered by the
native unit tests; a live elevated-app and a paste-blocked app were not available to drive by hand.

### Bugs found and fixed during verification

1. Replacing a whole line (triple-click selects through the trailing newline) merged it with the next line,
   because the AI result has no trailing newline. The selection's edge newlines are now preserved.
2. `WriteReplacementText` returned the sequence number while the clipboard was still open (it only advances
   on close), so the restore guard always thought the user had changed the clipboard. It now reads the
   number after closing.

## Open items / limitations

- Live OpenAI + Apply together was not run (no API key); Apply itself is provider-independent and was
  verified with the mock.
- Not tested on real hardware: an elevated/admin target, a paste-blocked app (so the Unicode-typing
  fallback path is covered only by unit tests), Gmail compose, WhatsApp Desktop, Microsoft Teams, Microsoft
  365 Word/Excel. Not claimed.
- Rich-text formatting preservation was checked only in Word 2010 (plain paragraphs); complex formatting was
  not exercised.
- Clipboard-session Apply (Word 2010) trusts the paste after re-verifying the selection, because UIA cannot
  confirm the result there — the same confidence as the Stage 2–3 clipboard capture.

## Live AI + Apply verification (2026-12-04, user's OpenRouter key)

Apply is provider-independent, so the body of Stage 6 was verified with the MockAIProvider. In addition, the
full chain was then verified with a **real** model, using the dev/BYO OpenAI-compatible provider (see
`docs/architecture.md`) and the user's own OpenRouter key (free model `particle-ai/particle-1:free`):

| Step                         | Result                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| Improve (English) in Notepad | ✅ real streamed result "…sentence needs some improvement…"                                    |
| Improve (Hinglish)           | ✅ "…aane me…" → "…aane mein…", stayed Latin-script Hinglish, script guard passed (no warning) |
| **Apply** the real AI result | ✅ Notepad line replaced with the live result, line 2 intact, clipboard restored               |
| Ctrl+Z after Apply           | ✅ restored the original text                                                                  |
| Rate-limited model           | ✅ surfaced as "Rate limit reached" with Retry                                                 |

So Apply works end-to-end with a genuine AI result, not only the mock. (RunCrate was also the user's key but
its workspace had $0 credit, so no RunCrate generation was possible.)
