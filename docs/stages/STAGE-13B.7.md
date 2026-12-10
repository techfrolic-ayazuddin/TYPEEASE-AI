# Stage 13B.7 — First-hold reliability and Windows build comparison

9 December 2026 · Windows x64 · TypeEase AI 1.0.0 · helper 0.6.0 · protocol 4

## 1. Executive summary

The owner sees an error while still holding the shortcut, before Listening appears. The shortcut could previously start a session before the helper finished configuring. This stage fixes that ordering and a separate stale microphone callback. A fresh development launch and an unpacked production launch passed. The executable path returned by the owner points to the unpacked candidate. The original installed failure still needs a physical reproduction tied to the installed executable.

## 2. Exact first-attempt error

The owner's screenshot reads “Voice typing is blocked in password fields. Focus an ordinary editable field, then hold your shortcut again.” It identifies the `password-field` rejection during native target validation, before Listening. The old helper also returned this code when reading the focused element's UI Automation `IsPassword` property threw an exception. The screenshot alone cannot distinguish that case from an explicit protected flag on the focused element.

The updated helper distinguishes the two results. On a held Teams shortcut it can re-read an unavailable flag once on the original enabled, focusable Edit after verifying ownership. To proceed it requires a false flag and the same focused runtime identity and active hold on both sides of that read, within the original 700 ms budget. An explicit true blocks immediately. A flag that remains unavailable produces `password-status-unverified` before any text read or recording. All subsequent editability, caret and insertion checks still apply.

Set `TYPEEASE_VOICE_DIAGNOSTICS=1` before launching this candidate to capture the first failure. Each pre-Listening failure record includes the app's fixed message, code, phase, attempt number and elapsed milliseconds. For example, the regression test for a target RPC timeout records `target-timeout` in phase `idle`. The trace omits session IDs, titles, text, transcripts, device identifiers and provider responses.

## 3. Confirmed shortcut activation defect

Previously the shortcut could register before the supervisor started. During startup, applying the current policy emitted a status update while the helper was still starting. The voice subscriber treated every status other than connected as a disconnect. A hold in that interval could cancel itself before target validation or microphone preparation. This was a separate defect. The owner's screenshot places the reported attempt inside target validation.

## 4. First-attempt reliability fix

The shortcut registers after the helper verifies protocol compatibility and acknowledges its initial configuration. A queued shortcut callback checks readiness again. A transition away from connected cancels an active hold. Idle or finished sessions keep their state. Settings shows “Waiting for native helper” during startup. A press before registration is unavailable and is never replayed.

For an accepted shortcut, the app sends the current policy, starts native hold and target verification, counts validation time toward the deliberate hold, then shows Preparing microphone. Listening requires a successful recorder start. A release during preparation cancels the attempt. Session and generation checks discard late native and recorder callbacks. A new hold cannot inherit an old recorder's error or cleanup. The fix introduces no blanket delay, background microphone or new keyboard polling.

## 5. Cold and warm measurements

| Fixture-free development observation | Fresh profile | Same profile after full process restart |
| --- | ---: | ---: |
| Application startup log to configured helper | 1,058 ms | 618 ms |
| Helper startup log to configured helper | 708 ms | 425 ms |

Both columns measure application startup. Physical cold and warm shortcut, target, adapter, visible overlay, microphone and Listening latencies remain unmeasured. In a controlled clock test a 300 ms hold with a 100 ms validation permits preparing at 300 ms. With a 450 ms validation it permits preparing at 450 ms. These numbers exercise the timing rule.

The owner trace timestamps shortcut, policy acknowledgement, native target return, overlay show request and renderer Listening acknowledgement. Subtract adjacent values for the corresponding intervals. Native target time includes adapter work. The trace does not independently measure COM initialization or display compositor paint.

## 6. Development versus installed root cause

The fresh development process used the project Electron runtime and `resources/native`. The production candidate used `release/stage13b7/win-unpacked/TypeEase AI.exe`; its actual helper PID resolved to the sibling `resources/native/TypeEase.Agent.exe`. Both accepted protocol 4. Packaged helper lookup uses the resource directory regardless of working directory. Only development accepts a helper path override.

The path the owner supplied matches that unpacked candidate. A distinct installed process and Start-menu shortcut target could not be identified in the inspected environment. The original app's path, helper PID, elevation, Windows session, settings migration, shortcut ownership, selected apps, auto-insert preference, provider configuration and failing stage remain unverified. Both binaries report 1.0.0. The inspected files supply no evidence of a stale production native payload.

## 7. Native helper hashes

After the password-check correction, the running development and unpacked helpers both loaded from directories containing `TypeEase.Agent.dll` with SHA-256 `1d987c3fdff0125ac2aea310c1195a3d5ecd810b7f24fe2f24ef9597854f51d7`. The table below records the earlier comparison before this correction.

| Source | SHA-256 |
| --- | --- |
| Development helper loaded in both QA runs, also matched the Release output before the production publish | `58719da67babcdfffe4c07c03a1d4270b0925c40d07bbc4afd56fdb05af9d3ed` |
| Release build output after production publish | `17ce4ee8a5285ab1f555b27c01f7865c7bb5aa491989f7a6c7d5cd7093ba45a9` |
| Fresh self-contained publish in `release/native-win-x64` | `17ce4ee8a5285ab1f555b27c01f7865c7bb5aa491989f7a6c7d5cd7093ba45a9` |
| Running Stage 13B.7 unpacked helper's directory | `17ce4ee8a5285ab1f555b27c01f7865c7bb5aa491989f7a6c7d5cd7093ba45a9` |
| Extracted Stage 13B.6 installer payload | `17ce4ee8a5285ab1f555b27c01f7865c7bb5aa491989f7a6c7d5cd7093ba45a9` |
| Helper actually launched by the owner's installed app | Pending installed process identity |

The updated package matches the self-contained publish across all 222 native files.

## 8. Development fixture

The two development QA launches explicitly removed `TYPEEASE_VOICE_FIXTURE`. Neither run exercised live transcription. The owner cannot confirm the variable's value in the earlier successful Teams run. Production selects the real transcriber and ignores the development fixture and mock provider overrides. Packaged QA supplied development overrides deliberately and verified normal provider mode. No paid provider calls were made.

## 9. Teams development acceptance

The owner reports earlier development success. The last supplied editor-level probe observed a focused, writable Chrome Edit in Teams, verified hosted ownership, a collapsed selection inside the document, a selection owner equal to the editor and a document owner below it. Other samples observed a read-only Document, an unfocused Pane or Terminal. The subsequent bounded descendant check is recorded in Stage 13B.4. Those observations do not establish which target was present during the failed hold. Current-build physical holds recorded for this stage: 0 of 10.

## 10. Teams unpacked acceptance

The real production voice renderer loaded, its authorized preload returned idle state, and the packaged helper connected. Voice was disabled during this startup check. Physical activation, release, transcript, caret insertion and Copy in the authorized composer are pending. Current-build physical holds: 0 of 10.

## 11. Teams installed acceptance

The owner reports failure with the installed app. The path supplied during this stage resolves to the unpacked executable. The installed app has no paired composer probe or controlled hold trace. Recording eligibility, transcription, insertion and Copy remain separate open checks. Installed physical holds documented against a verified path: 0 of 10.

## 12. Word, Notepad and Chrome

Automated native tests passed for standard edit targets, hosted controls, Word document and protection checks, and fallback on unverifiable identity. Earlier Word metadata identified a Win32 Pane. The current physical regression matrix consists of a blank unsaved Word page, an empty Notepad document, and the local textarea and contenteditable in `docs/fixtures/voice-editors.html`. No Stage 13B.7 physical recording or insertion result is available for these four targets.

## 13. Safety and clipboard

Policy, foreground ownership, password, writable-range and caret revalidation remain in force. A recording-eligible target with insufficient insertion evidence goes to explicit Copy when a transcript exists. A recording veto stops before microphone use. The successful Copy test still waits for native clipboard confirmation and dismisses after 500 ms. This stage neither accessed the owner's clipboard nor verified real clipboard restoration or Undo. No Teams message was sent.

## 14. Bugs fixed

- Registering before helper readiness exposed early holds to a false disconnect. Startup and actual disconnection now take distinct paths.
- Policy delivery failures, target RPC timeouts and helper busy responses could display the same generic failure. The app now identifies the operation and records allowlisted codes when tracing is enabled.
- Late callbacks from an older recorder could tear down or report against a newer attempt. Both recorder and overlay check the recording generation.

## 15. Files changed for this stage

Runtime: `src/main/index.ts`, `src/main/voice/voice-runtime.ts`, `src/main/voice/ptt-controller.ts`, `src/main/voice/target-message.ts`, `src/renderer/main/voice/recorder.ts` and `src/renderer/voice/main.tsx`.

Diagnostics and tests: `scripts/voice-diagnose.mjs`, `tests/unit/voice-runtime.test.ts`, `tests/unit/voice-ptt.test.ts` and `tests/unit/voice-recorder.test.ts`. The launcher can select a particular executable's sibling helper and prints its DLL hash.

Documentation: this report, the stage pointer in `AGENTS.md`, the report exception in `.gitignore` and the file inventory. Local QA harnesses and results are under ignored `docs/evidence/STAGE-13B.7/`. The unpacked build is under ignored `release/stage13b7/`.

## 16. Automated test results

| Check | Result |
| --- | --- |
| Vitest with `TYPEEASE_TEST_BUILD=1` | 53 files passed. 960 tests passed, 3 skipped, 0 failed, 963 total |
| .NET suite excluding ClipboardVaultTests and ReplacementClipboardTests | 316 passed, 0 failed, 0 skipped in the selected set. 13 desktop clipboard cases excluded |
| Strict main and renderer TypeScript checks | Passed |
| ESLint with zero warnings allowed | Passed |

Four new tests cover registration across readiness/disconnect, a first target timeout followed by a successful deliberate hold, idle versus active disconnection, and stale recorder callbacks. Existing tests exercise short taps, slow target validation, duplicate events, releases, permission errors, transcription, insertion revalidation, late responses and explicit Copy.

## 17. Production build

The production build and win-x64 native publish passed. Electron Builder created a directory-only candidate with the project's installed Electron 45.6.1 distribution. Verification inspected 5,744 ASAR entries, compared current bundles and resources by hash, checked x64 executables and the self-contained helper, and passed the existing credential-pattern checks. The candidate started, loaded its authorized voice overlay IPC, and shut down with its helper. The candidate is unsigned and its production update policy is disabled.

## 18. Installer

The physical development and unpacked acceptance gate remains open. No Stage 13B.7 installer or new installer checksum was generated. The existing Stage 13B.6 artifact at `release/TypeEase-AI-Setup-1.0.0.exe` was rehashed for identification only. It is **180,042,093 bytes**, SHA-256 `1a0d043430374f091cca86230d7f47bdf23899033621754b46dc748aa5a754b4`. It predates these TypeScript changes.

## 19. Fresh-profile credential isolation

QA used isolated profiles. The unpacked app reported 12 unconfigured providers, both transcription providers unconfigured, empty history and writing preferences, and no secrets file. Voice and selection detection were disabled. QA recorded zero provider network calls and zero startup-setting writes. Development and unpacked QA processes exited cleanly with their helpers.

## 20. Owner acceptance checklist

1. For the original installation, open Start, find TypeEase AI, choose **Open file location**, then open the shortcut's **Properties → Target**. Compare that path to the running executable. A path under `release/stage13b7/win-unpacked` identifies the candidate. With only the intended copy running, use the commands below to identify its executable and child helper. Share paths and hashes only. Use Task Manager's Details tab to compare session ID and elevation of the app, helper and editor if they differ between runs.
2. For a provider-free test, use a disposable TypeEase profile with both transcription providers unconfigured. Avoid changing saved keys. Enable voice, choose the same shortcut and device, and match selected-app rules, hold threshold, output mode and auto-insert across builds. Close competing TypeEase instances through the tray. Open the designated empty disposable editor. For Teams use only the already-open, empty **the authorized self-chat** self-chat composer.
3. In PowerShell in the project, set `$env:TYPEEASE_VOICE_DIAGNOSTICS='1'` and remove the session's fixture setting with `Remove-Item Env:TYPEEASE_VOICE_FIXTURE -ErrorAction SilentlyContinue`. Start development with `npm.cmd run dev` or the candidate with `& '.\release\stage13b7\win-unpacked\TypeEase AI.exe'` from that shell. The old installer predates the new trace. For that build record the exact popup wording and its position relative to Listening.
4. Test **one fresh process start and nine further holds per build**. Use the authorized Teams composer for the first two, then two each in empty Notepad, a blank unsaved Word document, the local Chrome textarea and the local Chrome contenteditable. For each trial hold the shortcut once, note whether Preparing and Listening appear, say a short synthetic phrase only after Listening, then release. Count a failure as that trial. Record release and the first subsequent visible outcome. Without a key, an actionable provider setup message after recording is expected. Leave transcript, insertion and Copy marked untested in this mode. A subsequent live transcription test requires explicit provider authorization.
5. In TypeEase **Settings → Advanced → Logs folder → Open folder**, open PowerShell in that folder and run the filtered command below. Share only lines for the relevant attempt and the exact popup wording. For each build record editor, cold/warm, first-hold result, elapsed times, release, transcript availability, insertion at original caret, Copy, and failure code. If no trace lines appear, record the shortcut status in Settings and which build was running. After testing, clear the temporary diagnostics variable and restart TypeEase.
6. To compare target evidence independently, run the three metadata-only probes below, one at a time from the project. Click the same empty Teams self-chat composer and keep the blinking caret there for the indicated interval. Each probe prints its helper DLL hash and a JSON report. Leave existing drafts untouched. Never press Enter or activate Send. A successful probe does not exercise recording or insertion.

```powershell
# Identity of running TypeEase apps and their helpers
Get-Process -Name 'TypeEase AI','electron' -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'TypeEase AI' -or $_.Path -like '*\TypeEaseAI\node_modules\electron\*' } | Select-Object Id,Path
Get-CimInstance Win32_Process -Filter "Name='TypeEase.Agent.exe'" | Select-Object ProcessId,ParentProcessId,ExecutablePath

# From the app's logs folder, after an attempt
Select-String -LiteralPath '.\typeease-ai.log' -SimpleMatch 'Voice hold diagnostic' | Select-Object -ExpandProperty Line -Last 25

# From the project directory
$unpacked = (Resolve-Path '.\release\stage13b7\win-unpacked\TypeEase AI.exe').Path
npm.cmd run voice:diagnose -- --teams
npm.cmd run voice:diagnose -- --teams --app-exe "$unpacked"
$installed = Read-Host 'Paste the installed executable path from shortcut Properties, without surrounding quotes'
npm.cmd run voice:diagnose -- --teams --app-exe "$installed"
```

## 21. Release blockers

The failed operation is now known. The owner's first Teams hold on the corrected build, physical cold and warm timings, a verified installed binary and paired same-composer evidence are still pending. End-to-end release, real transcript, safe insertion and Copy also await physical testing.

## 22. Verdict

**FAIL.** Startup ordering and recorder cleanup were corrected. First-hold reliability on the owner's machine and the installed Teams failure remain unresolved. The installer rebuild is held for the requested acceptance gate.
