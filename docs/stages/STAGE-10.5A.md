# Stage 10.5A: Custom Instructions and Personal Writing Style

Review date: 7 December 2026. Only Stage 10.5A was implemented.

## 1. Executive Summary

Custom Instructions is available in More Actions. Writing Style adds optional local tone, length, language, writing preferences, personal instructions and protected vocabulary. Existing provider routing, cancellation, streaming and native safety checks remain in use. Entering instructions makes the captured session Copy-only. Automated checks pass; interactive native compatibility checks remain outstanding.

## 2. Starting Repository Baseline

Branch: `codex/stage-10`. HEAD: `52a8a40a691d2bee195df44c3ef1886c1a2d8731`.

The initial working tree already contained 52 modified tracked files and 3 untracked Stage 10 files. That work was preserved. Before implementation, the actual Vitest run passed 485 tests, failed 0 and skipped 4 across 33 files. Three skips required live-provider authorization; the fourth required emitted build assets. Build and lint passed. The filtered native baseline passed 127 cases, with 13 clipboard-dependent cases excluded.

## 3. Implementation Plan Followed

Read the repository guidance, Stage 10 record, architecture, IPC and compatibility documents; inspect the popup, settings, AI and native replacement paths; run the baseline; add validated preferences and custom actions; integrate prompts and cache identities; add the controlled-focus editor and settings UI; run regression checks and isolated Electron UI verification; update the handoff. The ui-ux-pro-max skill guided reuse of the existing UI components and tokens.

## 4. Custom Instructions Implementation

The stable action ID is `custom-instructions`. More Actions retains Simplify, Shorten, Rewrite, Expand and Change Tone, adding Custom Instructions. The four primary tabs and separate More Variations remain.

The editor has a multiline field, suggestions, character count, language selector, Back and Generate. Instructions are trimmed, nonempty and limited to 2,000 JavaScript string characters. Typing does not request generation. Generate uses the original captured source and current instruction. Closing or capturing new text clears the session instruction. Retry uses the current request; custom-action errors offer Edit instructions.

## 5. Native Focus and Selection Safety

The existing popup is normally non-focusable. On an explicit instruction-editor action, PopupController first invalidates selection validity, cancels work, and only then enables focus on that window. The original capture, target window and process identity remain in memory. Own-window foreground notifications do not dismiss this editor.

Back and Generate restore non-focusable behavior. They never activate the original target. Apply is disabled in the UI and rejected in the controller for the invalidated capture, including after Back. A new capture is required for Apply. Copy Instead acts only on an explicit click. No native replacement guard was changed for Stage 10.5A; no Enter simulation or message sending was added.

## 6. Personal Writing Style Implementation

Settings → Writing Style contains the master toggle, eight tone choices, four length choices, all existing output languages, six preference flags, optional personal instructions and a dictionary. Personalization defaults off; tone and length default to Match original, and language defaults to Same as input. Technical-term and name/number preservation default on; other flags default off.

Disabled preferences are omitted from requests. Disabling preserves saved configuration and cancels current generation. Preferences are still editable while disabled. Personal instructions are capped at 2,000 characters.

## 7. Personal Dictionary Implementation

Add, edit, delete and confirmed clear are implemented. Entries are trimmed, nonempty, at most 80 characters and contain no ASCII control characters. Maximum: 100 entries. Duplicates are compared case-insensitively using the en-US locale. Matching source terms ignores case, while prompts require preserving each source occurrence's spelling and case. Absent dictionary terms must not be inserted. This is a model instruction, not a post-generation guarantee.

## 8. Settings Persistence and Migration

Settings version is 5. Versions 1–4 migrate additively through existing normalization; invalid individual writing-style fields fall back independently. Unrelated provider/model configuration, app rules, writing defaults, theme, privacy, history and shortcut behavior are retained. No credential-store migration was introduced.

Whole-section updates use strict validation. Writing Style reset changes only that section and requires confirmation. Dictionary clearing has its own confirmation. Unit round trips and isolated on-disk persistence were checked; the UI confirmed saving, disable-without-deletion and reset behavior. A full interactive app restart workflow was not separately performed.

## 9. AI Provider Integration

Requests use AIService, AIManager and the active provider/model. Responses, Chat Completions, Gemini and Anthropic use their existing adapters and shared prompt builders. Provider transports and model IDs were not changed. Both normal and alternatives prompts receive applicable instructions. No live-provider request was made.

Existing abort signals, stale-response guards, error mapping, retry and ScriptGuard remain active. Tests verify custom request fields, active route/model changes, cancellation and cache behavior. Mock output demonstrates the UI pipeline only; it does not demonstrate model obedience or writing quality.

## 10. Personalization Precedence

The exact order is application safety/output rules, current action/variation/explicit output language, the resolved per-app or global initial writing mode, enabled compatible preferences, then source defaults. The resolved default is the initial action rather than a second competing prompt.

Grammar omits preferred tone, length, freeform style instructions and broad rewrite preferences. Shorten and Expand omit conflicting preferred length. Explicit tone actions and variations omit preferred tone. Concise variation also omits preferred length. Language rules override freeform preferences. A false preference flag never requests the opposite behavior.

## 11. Language Preservation

Same as input retains the existing language/script policy. A saved preferred language appears as an explicit popup choice; it never triggers translation automatically. The editor's language selector takes priority over instruction-language recognition.

Convenience recognition handles clear English phrases such as “in Hindi”, “in simple Hinglish”, “in Roman Hindi” and “into French”. Negative or complex wording is handled conservatively. This is not a general natural-language parser; use the selector for an unambiguous override.

Deterministic fixtures cover English, Devanagari Hindi, Roman Hinglish, mixed Hindi-English, French, Spanish and Arabic across prompt builders. These tests verify target/script routing and rules, not live output quality.

## 12. Privacy and Security

Preferences use ordinary local settings and are not encrypted. The UI says relevant enabled instructions accompany explicit generation requests to the chosen provider and advises against secrets. There is no learning from history, messages or clipboard contents.

Custom instructions stay in the popup session and are not added to history. Existing privacy settings still govern stored source/result text. Instructions and dictionary entries are excluded from diagnostic logging. Cache identities hash instruction/context data. Neither cache is persisted. Application format and security rules remain in system instructions; user intent is serialized as user data. Selected text remains untrusted source material. This separation does not claim that model prompt injection is impossible.

Strict popup action validation includes a positive session ID; stale editor actions are ignored. Existing trusted-sender checks and settings validation remain. Renderer credentials, password protections, blocked apps and native replacement checks were not relaxed.

## 13. UI/UX Verification

Used visible Electron windows with synthetic data and temporary profiles. Inspected captures of Writing Style in Light and Dark and the instruction editor/result. Follow Windows rendering was exercised as well. At 150% device scale, settings widths of 900 and 1100 DIP had no document horizontal overflow. The editor used the existing 380-DIP card and work-area limit; the tested window was 414 × 428 DIP including transparent insets.

The editor visibly focused its labeled textarea; empty Generate was disabled. Light, Dark and System produced the expected palette. Existing token-based controls and a shared Textarea with focus/disabled styling were reused, with a Design Preview example. Full physical keyboard navigation, a contrast audit, multiple-monitor DPI changes and every possible work-area size remain unverified.

## 14. Bugs Discovered and Fixed

An invalid selection needed an internal Apply guard as well as a disabled button. The controller now rejects it, including a reentrant attempt during focus handoff. Cache identity needed the mode when enabled personalization changes the prompt even with a variation selected; both cache layers now distinguish that context.

Preference changes now cancel stale work and clear the session cache. Cancelling instruction entry during generation no longer leaves a loading state. Custom-action errors remain editable. Existing default-mode selectors explicitly exclude the session-only custom action. Strict TypeScript and lint issues found during implementation were fixed without weakening checks. Early failing test expectations were updated for the added settings section/defaults; the final suite passes.

## 15. Files Modified and Created

New Stage 10.5A files:

- `src/shared/settings/writing-style.ts`
- `src/shared/ui/Textarea.tsx`
- `src/main/ai/prompts/personalization.ts`
- `src/renderer/popup/InstructionEditor.tsx`
- `src/renderer/main/screens/settings/sections/WritingStyleSection.tsx`
- `tests/unit/stage105-personalization.test.ts`
- `docs/stages/STAGE-10.5A.md`

Stage 10.5A also updates `AGENTS.md`, `README.md`, `docs/architecture.md`, `docs/ipc-protocol.md`; shared AI/settings/popup types and reducer; AI request types, service, cache, prompt builders and prompt version; main wiring, popup controller/window; popup view; settings navigation/screen/AppsSection; Design Preview; and unit tests for settings, navigation, AIService and PopupController. The working tree also contains earlier Stage 10 changes, including native code. Those are not new Stage 10.5A implementation claims.

## 16. New Regression Tests

Added 46 cases relative to the baseline: 41 in the new personalization suite, four PopupController cases and one AIService case. Coverage includes bounds, whitespace, strict payloads, Unicode dictionary terms, duplicate detection, old settings versions, normalization, persistence/reset isolation, disabled prompts, action conflicts, seven language fixtures, all tone/length values, injection boundaries, provider/model/cache identity, stale sessions, cancellation, focus invalidation, explicit Copy and privacy-safe logging. Existing adapter, script guard, Apply, storage and language tests remain part of the full run.

## 17. Exact Passed, Failed and Skipped Test Counts

Final Vitest run: **532 passed, 0 failed, 3 skipped; 535 total; 34 test files passed**. Run after production build with `TYPEEASE_TEST_BUILD=1`, so the emitted migration asset check ran. The three skipped tests require live-provider opt-in. No test was newly skipped to hide a failure.

The baseline's fourth skip was enabled by the build flag. Therefore 485 baseline passes + 46 new cases + one enabled build-assets check = 532 final passes.

One intervening default-concurrency rerun reported 531 passed, 1 failed and 3 skipped: the existing language-detection performance assertion took 118 ms against its 50 ms limit. No assertion or test was changed. The complete final run used `npm test -- --reporter=dot --maxWorkers=2 --minWorkers=1` with `TYPEEASE_TEST_BUILD=1` and passed all 532 runnable tests. Earlier default-concurrency runs also passed. The timing assertion remains sensitive to machine load.

## 18. Production Build, Typecheck and Lint Results

`npm run build` passed, including both strict TypeScript checks and all production bundles. `npm run lint` passed with zero warnings. Production SQL migration assets were emitted. Existing dependency comments in Zod produce Rollup pure-annotation warnings; they do not fail the build. `npm run dev` launched in an isolated profile, loaded the renderer and initialized the database. Selection detection and the capture hotkey were disabled in that profile. The test-owned process tree was stopped afterwards. No packaging was run.

## 19. Native Test Results

`npm run native:build` passed and published the helper. The directly executed PowerShell command was:

```powershell
dotnet test native/TypeEase.Agent/TypeEase.Agent.sln --filter 'FullyQualifiedName!~ClipboardVaultTests&FullyQualifiedName!~ReplacementClipboardTests'
```

Result: **127 passed, 0 failed, 0 runner-skipped**. The filter excluded **13 clipboard-dependent cases**; those are not passes or runner skips. The station clipboard was not deliberately read or changed for testing. Stage 10.5A added no native helper change.

## 20. Manual Testing Results

Isolated Electron UI automation, using visible windows and DOM actions, verified settings navigation, local instruction saving, enable/disable persistence, duplicate rejection, dictionary edit/delete/confirmed clear and confirmed Writing Style reset. Unrelated settings remained present. The popup check verified the More Actions entry, real window focusability, focused textarea, blank submission blocking, mock generation, restored non-focusability, disabled Apply, one explicit synthetic copy call and zero Apply calls. Custom instructions were absent from settings.

Copy and Apply in this popup harness used synthetic handlers; the system clipboard and a real target editor were not involved. UI captures were visually inspected. These are not claims of a physical keyboard test or native replacement verification.

## 21. Documentation Updated

Updated README, architecture, IPC and AGENTS, and created this 24-section record. Documented schema version, limits, focus strategy, Copy-only behavior, precedence, dictionary matching, provider disclosure, validation and verification boundaries. Existing compatibility claims were not expanded with untested results.

## 22. Remaining Issues and Limitations

Interactive target recapture, native Apply/undo, clipboard restoration/history, real-app selection changes, password/excluded-app checks, tray lifecycle, second-instance behavior, multiple-monitor DPI transitions and complete keyboard navigation were not reverified in this stage. The 13 clipboard-dependent native cases remain excluded. Live-provider generation quality, language fidelity and protected-vocabulary obedience remain unverified. Existing Stage 10 outstanding checks still apply.

Custom editor sessions intentionally require recapture for Apply. Language recognition is conservative; the explicit selector is authoritative. Preferences are local plaintext settings. No new known critical implementation defect remains after the checks above.

## 23. Git Status

Branch and HEAD remain unchanged. Final status: 59 modified tracked files, 10 untracked files, 0 staged changes. This includes the preserved Stage 10 work. No commit, merge, tag, push, stash, reset, clean or installer build was performed. Temporary QA harnesses, profiles and screenshots live outside the tracked source tree or in ignored build output.

## 24. Final Verdict

**PASS WITH WARNINGS – Core implementation works, but specific checks remain unverified.**

The outstanding checks are listed in sections 13, 19 and 22. Stop after Stage 10.5A; Stage 10.5B and later stages require the owner's review.
