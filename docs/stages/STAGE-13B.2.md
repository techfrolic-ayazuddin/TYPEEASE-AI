# Stage 13B.2 — Development recovery and editor verification

8 December 2026. Owner review checkpoint. No installer rebuild or Stage 13C.

## 1. Executive Summary

**PASS WITH WARNINGS.** Actual `npm run dev` launch and restart pass. The app renders, connects to the rebuilt helper, persists synthetic settings, rejects a duplicate instance and shuts down cleanly. Teams automatic insertion remains unavailable through the current adapter. Word, Notepad and Chrome/Edge voice acceptance remains pending.

The owner reported an empty, focused Teams self-chat composer displaying the Copy fallback. No diagnostic JSON has yet been supplied. A metadata probe and disposable browser fixture are ready for owner use. Desktop Computer Use recovery failed before any external editor was inspected. No insertion adapter was broadened.

## 2. Confirmed Electron Launch Root Cause

Installed versions are Electron 45.6.1 and electron-vite 6.0.0. Electron no longer has a postinstall binary download; requiring the package invokes its official lazy installer. electron-vite resolves the package and reads `path.txt` directly, bypassing lazy installation. Its missing-path branch throws “Electron uninstall”. This explains the reported fresh-install error despite successful bundle compilation. `ignore-scripts` was false; there was no evidence of antivirus removal.

At inspection time, `path.txt` and the binary were already present. The original missing-file state was not recreated by deleting a working installation. The startup mismatch was confirmed in installed source; failure handling is covered by focused tests. Separately, this host inherited `ELECTRON_RUN_AS_NODE=1`, which must not reach the app child.

See Electron's official [installation documentation](https://www.electronjs.org/docs/latest/tutorial/installation) and electron-vite [issue 904](https://github.com/alex8088/electron-vite/issues/904) for the lazy-install integration problem.

## 3. Development Environment Fix

`scripts/dev.mjs` requires the pinned Electron package before launching electron-vite. It verifies the executable exists, the extracted version matches the package, and the executable reports the same Electron version. Runtime path overrides are rejected. Inherited Node mode is removed only from the development child, preserving the parent environment and selected user-data directory.

`package.json` routes `dev` through the wrapper; native-helper predev preparation remains. Dependency pins and lockfile are unchanged from this stage's baseline. No `path.txt` was fabricated, alternate runtime substituted, ACL changed or security feature disabled.

## 4. Successful npm run dev Verification

After the owner exited the earlier instance, the shared helper was rebuilt. Actual fresh and restart sessions used a temporary isolated profile with capture, hotkeys, voice and auto-insert off. The profile had no credentials or owner history. Inherited Node mode was deliberately present at the wrapper boundary.

| Check | Result |
| --- | --- |
| Fresh development launch and restart | Passed; exit code 0 for both |
| Runtime / renderer | Electron 45.6.1; actual localhost Vite renderer |
| Main window, preload and Settings | Passed; rendered screenshot inspected |
| Native helper | Connected, version 0.6.0, both sessions |
| Synthetic theme and selected-app persistence | Passed across restart |
| Close/hide and show/restore | Passed |
| Duplicate instance | Exited 0; one main window remained |
| Preload/renderer crashes | None observed |
| Provider calls / startup writes | 0 / 0 in instrumented QA |
| Graceful quit and helper exit | Passed for both sessions |

The command sandbox initially caused Electron's Windows runtime ACL check to abort before a window opened. The same isolated QA passed outside that command sandbox. No ACL was changed and no `--no-sandbox` flag was used. An initial QA assertion expected obsolete Settings wording; correcting the harness required no app change. These checks establish development launch and lifecycle, not physical tray clicks, microphone operation or external insertion.

## 5. Computer Use Availability

Official Windows Computer Use initialization and reset/recovery failed with `Trusted RPC service is not configured: sky`. Further retries stopped. No external window was inspected, clicked or typed into. No PowerShell UI automation, Word COM automation or synthetic external input replaced the unavailable tool. Owner assistance is required for actual editor observations.

## 6. Native Diagnostic Workflow

After building the helper, run from the project directory:

```powershell
npm.cmd run voice:diagnose -- 12
```

Focus the intended empty disposable editor within 12 seconds, without pressing the voice shortcut. One JSON report appears in the terminal, then the command exits. Default delay is eight seconds; accepted delays are 3–15 seconds. Diagnostics are inactive unless explicitly invoked.

This standalone mode bypasses AgentHost, hooks, microphone, settings and clipboard. It reports sanitized executable/control/framework metadata, protection/focus flags, UIA patterns, hosted ownership, read-only/editable evidence, selection/caret booleans, native adapter candidate and fixed reason codes. It never reads text, UIA names/values, document ranges, window titles, chat history, credentials, audio or transcripts. Unknown password protection blocks deeper inspection. The background MTA probe has a 1.5 second result deadline; raw provider errors are not returned.

`insertionAuthorized` is always false. App policy and auto-insert consent are not evaluated. A candidate still needs full session, text, caret, foreground and clipboard validation. A later snapshot cannot retrospectively identify every condition of an earlier voice session.

## 7. Teams Composer Verification Results

The owner reports that the empty, focused self-chat composer showed: “Cannot verify safe insertion at this app's caret. Use Copy, then paste the transcript yourself. Automatic insertion is unavailable for this control.” No terminal JSON has yet been supplied. The executable, focused control, framework, renderer ownership, patterns and precise native rejection remain unmeasured.

Only **the authorized self-chat** is in scope. No agent opened another chat, inspected history, changed a draft, sent a message or pressed Enter. Use only an empty disposable self-chat composer for the pending snapshot.

## 8. Teams Automatic Insertion Results

The exact popup is emitted by `src/main/voice/ptt-controller.ts` when auto-insert is enabled but the session is not insertable. Native `VoiceHold` can accept a writable UIA target for recording, then return `insertable: false` and `caret-insertion-unverified` when `VoiceTarget.Capture` returns null. Empty and focused does not prove a safe native insertion target.

`VoiceTarget.KindFor` accepts only standard `Edit`, or `RichEditD2DPT` owned by `notepad.exe`. There is no Teams composer adapter. Capture also checks native focus/process, protection state and bounded native text/selection. Hosted renderer controls may fail these checks despite writable accessibility metadata. The popup alone cannot identify the failed check on this machine. The pending JSON distinguishes ownership/range/caret failures from an unsupported native control.

No automatic Teams insertion passed. No blind Ctrl+V, UIA SetValue, broad RichEdit exemption, SendKeys or automatic sending was added. Explicit Copy remains the fallback. A new adapter requires measured target identity, stable caret, insertion verification, focus-change rejection and Undo/clipboard acceptance.

## 9. Microsoft Word Results

No actual Word diagnostic or voice test was completed. Blank unsaved document identity and stable caret remain unverified. Protected/read-only documents must remain blocked. No Office protection was weakened, and no macro or COM insertion path was added. Unicode, multiline and Undo acceptance remain pending. The current native voice adapter has no verified Word document insertion path; Copy remains the fallback when recording eligibility is established.

## 10. Browser Editor Results

The [local fixture](../fixtures/voice-editors.html) has an empty textarea, text input and multiline contenteditable, plus a synthetic read-only field and empty password field. It has labels and focus styling, no scripts, submission, storage or network access. Its five control types and sandboxed Electron preview were inspected.

Chrome and Edge were not tested. Fixture structure and Electron preview do not establish browser recording/insertion or Teams web, Gmail or WhatsApp compatibility. Each browser/control needs a separate owner result. Leave the password field empty.

## 11. Notepad Regression Results

The owner previously reported working Notepad insertion. No new physical recording/insertion test was performed here. The narrow adapter and its newline/caret handling remain unchanged. Native coverage passed; physical Unicode, multiline, focus-change, clipboard and Undo regression remains pending.

## 12. Safety and Clipboard Verification

Selected-text Apply, two-key Push-to-Talk, output language, app allow-list, sensitive-app/password protection, explicit auto-insert consent, foreground/caret validation, clipboard ownership/restoration and no-send behavior retain their existing paths. Settings v5 and protocol v4 are unchanged.

Pure policy/session tests passed. The diagnostic accesses neither clipboard nor input APIs and cannot authorize insertion. Physical clipboard-race/restoration and Undo tests were not run. Thirteen clipboard-dependent native cases were deliberately excluded to avoid disturbing the owner's clipboard; they are not counted as passes.

## 13. Bugs Discovered and Fixed

1. electron-vite bypassed Electron's lazy installation: the wrapper resolves and verifies the official package first.
2. Inherited Electron Node mode reached development startup: removed only from the development child.
3. The new diagnostic initially rejected uppercase `.EXE` names: a focused test caught it; normalization now precedes validation.

The Teams popup was traced to the unverified insertion-target branch. Automatic insertion remains unresolved there; no unsafe workaround was introduced. ESM injection and Settings-label mistakes were private QA harness issues, not product defects.

## 14. Files Modified

Changes introduced in this stage:

- `package.json`; new `scripts/dev.mjs`, `scripts/voice-diagnose.mjs` and `tests/unit/dev-runtime.test.ts`.
- Native `Program.cs` and `Voice/VoiceTarget.cs`; new `Voice/VoiceDiagnostics.cs` and `tests/TypeEase.Agent.Tests/VoiceDiagnosticsTests.cs` under `native/TypeEase.Agent`.
- `.gitignore`, `AGENTS.md`, `README.md`, `docs/architecture.md`, `docs/USER-GUIDE.md`, `docs/compatibility-matrix.md`, `docs/PUBLIC-FILES.json`, this report and `docs/fixtures/voice-editors.html`.

Earlier-stage modifications were retained. Private QA scripts, logs, JSON and screenshots remain ignored; temporary profiles are outside the repository. Rebuilt helper output is ignored.

## 15. Automated Test Results

| Verification | Result |
| --- | --- |
| Full Vitest with `TYPEEASE_TEST_BUILD=1` | 51 files passed; 931 cases passed, 3 skipped, 0 failed |
| Focused development-runtime tests | 8 passed, included above |
| Native tests | 220 passed, 0 failed, 0 skipped among selected cases |
| Native exclusions | 13 clipboard-dependent cases |
| Main / renderer TypeScript checks | Passed via production build |
| ESLint | Passed, zero warnings |
| Production build | Passed |
| Native build | Passed, zero compiler warnings/errors |
| Native publish | Passed after retry with NuGet access |
| Independent actual dev launch/restart | Passed, separate from production build |

Run the native filter directly in PowerShell:

```powershell
dotnet test native/TypeEase.Agent/TypeEase.Agent.sln --no-restore --nologo --filter 'FullyQualifiedName!~ClipboardVaultTests&FullyQualifiedName!~ReplacementClipboardTests'
```

The final Vitest run enabled the emitted migration-assets check; only three live-provider cases remain skipped. The earlier default run passed 930 cases with four skips. The native SDK emitted an artifacts-directory temporary fallback warning, with no test failures. Initial sandboxed NuGet access was blocked; the approved retry published successfully. No test made a paid provider call.

## 16. Owner-Assisted Manual Test Checklist

First collect metadata using section 6. This requires no recording or provider call. Paste JSON only, not chat/document contents. Focus the empty self-chat composer without pressing the voice shortcut; repeat with a blank unsaved Word document.

Before a later live voice test, explicitly authorize any paid provider use. Use synthetic phrases and temporary empty editors. Set the app allow-list as intended and enable auto-insert deliberately. Retain security controls. Stop after a failed preflight and record its reason. Never send a Teams message or press Enter to submit it.

Record Yes / No / Blocked / Pending independently for each column, plus the sanitized reason. The owner observation establishes only the Teams popup, not all voice stages.

| Disposable target | Recording starts | Overlay visible | Transcription returns | Automatic insertion | Explicit Copy works | Diagnostic reason |
| --- | --- | --- | --- | --- | --- | --- |
| Notepad, blank unsaved document | Pending | Pending | Pending | Pending | Pending | Pending |
| Teams, empty authorized self-chat composer | Pending | Pending | Pending | Owner reports unavailable | Pending | Metadata pending |
| Word, blank writable unsaved document | Pending | Pending | Pending | Pending | Pending | Pending |
| Chrome, local textarea | Pending | Pending | Pending | Pending | Pending | Pending |
| Chrome, local contenteditable | Pending | Pending | Pending | Pending | Pending | Pending |
| Chrome, local text input | Pending | Pending | Pending | Pending | Pending | Pending |
| Edge, local textarea | Pending | Pending | Pending | Pending | Pending | Pending |
| Edge, local contenteditable | Pending | Pending | Pending | Pending | Pending | Pending |
| Edge, local text input | Pending | Pending | Pending | Pending | Pending | Pending |

Additional acceptance:

1. Use synthetic Unicode and two lines in Notepad, Word and multiline browser fields. Confirm exact placement, one expected Undo and no duplicate insertion. Close documents without saving.
2. Verify Word document identity and stable caret. Test protected/read-only rejection separately, retaining Office protection.
3. In each browser, separately test read-only and empty password fields. Expect recording and insertion blocked. Never enter a password.
4. Change focus before release and before insertion between disposable targets. Expect fail-closed cancellation and no insertion into the newly focused app.
5. Use a synthetic clipboard marker to check preservation/restoration. Change it during a pending action; the newer clipboard must not be overwritten. Record uncertainty instead of retrying blindly.
6. Check app exclusion, auto-insert off, explicit Copy and selected-text Apply separately under owner control.

Do not promote a unit test or another app's result to a real-editor pass.

## 17. Remaining Blockers

Desktop Computer Use RPC is unavailable. Owner Teams/Word JSON is pending. The Teams popup is owner-confirmed, but its exact control/ownership/caret rejection is unmeasured. No verified Teams or Word insertion adapter exists. Physical microphone, multilingual transcription, clipboard/Undo, Notepad and per-browser acceptance remain pending.

## 18. Installer Rebuild Status

Not rebuilt; owner confirmation of corrected behavior is required first. Existing unsigned `release/TypeEase-AI-Setup-1.0.0.exe` remains 180,021,817 bytes, SHA-256 `cc3133b3eba20ce3502c2dc3b3483a1dbc495d6e9cf4b04d407002b6c082324b`. It predates this stage's dev wrapper and diagnostic. No new installer credential-isolation or production-resource claim is made.

## 19. Documentation Updated

README, architecture, user guide, compatibility matrix and agent handoff describe development recovery and diagnostic limits. Exact public exceptions were added for this report and the fixture. The inventory contains 454 files, including 130 documentation files; 256 relative Markdown links and 52 public/private ignore cases passed with no problems. SDD Markdown/PDF/print HTML, 30 diagram pairs, 25 GIF/poster assets and earlier reviewed exceptions were preserved. No media was regenerated or represented as actual editor acceptance.

## 20. Git Status

The stage began with 103 dirty status entries and an empty index; the final check has 108 entries. Earlier dirty paths were preserved. Nothing was staged, committed, pushed or published; history was not rewritten. Lockfile SHA-256 remains `dbee50bd6502574e981e2499dae4d65f874d50bac50c3cf5b4bfe3d3d380b28e`. The installer hash and size also match the baseline. No deployment, installer rebuild or Stage 13C work occurred.

## 21. Final Verdict

**PASS WITH WARNINGS** under this stage's definition: development launch is recovered and verified, while specified real-world checks remain pending. This is not a Teams or Word automatic-insertion pass. Stop for owner review and metadata collection before extending an adapter or rebuilding the installer.
