# TypeEase AI — Stage 13B.3

8 December 2026. Diagnostic and Copy fixes verified. **Stage incomplete:** Teams automatic insertion and Word recording/insertion remain unresolved.

The owner ran `npm.cmd run voice:diagnose -- 12` four times and received the focus instruction but no JSON. After the launcher repair, the owner supplied JSON from both Teams and Word. The owner reports that Notepad works, Teams recording/transcription succeeds with Copy fallback, and Word rejects the target before recording.

## Diagnostic root cause and repair

The launcher used `stdio: "inherit"` for a helper built as Windows `WinExe`, which has no attached console. A real terminal reproduction invoked only invalid diagnostic arguments (delay zero), so it exited before desktop inspection. The helper's fixed usage message disappeared with inherited handles and was captured with explicit pipes. With a redirected command runner, inherited output had appeared; that environment difference explains why the original verification missed the owner's PowerShell failure.

The launcher now uses stdin ignored and stdout/stderr piped, waits for `close` so output is drained, validates the report envelope and prints formatted JSON. Empty output, malformed reports, nonzero exit and startup failure produce fixed error messages and a failure exit status. Output is bounded to 64 KiB and runtime to the requested delay plus ten seconds. Raw native stderr is drained without exposing exception details or paths. There is no native rebuild requirement for this JavaScript repair.

The owner subsequently confirmed actual JSON from `ms-teams.exe` and `winword.exe`. This verifies report delivery in the owner's workflow. Native metadata collection, eligibility and insertion code were not changed.

## Measured compatibility findings

| Evidence | Teams | Word |
| --- | --- | --- |
| Focused control / framework | Edit / Chrome | Pane / Win32 |
| Enabled, focused, non-password, runtime identity | Confirmed | Confirmed |
| Ownership | Verified hosted renderer | Verified same-process control |
| TextPattern / TextPattern2 / ValuePattern | Yes / no / yes | No / no / no |
| Writable evidence | Range and value explicitly writable | Unknown |
| Selection range | One range; collapsed position not measured | No range |
| Native adapter / rejection | None / native-focus-process-mismatch | None / editable-range-unverified |

Teams recording eligibility is supported by the reported writable accessibility range. The native insertion adapter still requires an Edit or narrow Notepad control in the foreground application's process, with native text/selection snapshots and targeted WM_PASTE. The measured hosted renderer fails that same-process requirement. Removing the process check alone would not supply a safe paste target or verified caret. The report does not establish a collapsed TextPattern insertion range, range stability, Unicode/multiline insertion, clipboard restoration or Undo. Absence of TextPattern2 alone is not proof that all UIA insertion strategies are impossible. A verified hosted-editor adapter requires further target-specific evidence and acceptance testing.

Word exposes a focused Pane without TextPattern, TextPattern2 or ValuePattern. TypeEase therefore has no positive writable-range evidence; enabled/focused/non-password flags alone do not prove that it is an editable, unprotected document. Recording is rejected before insertion. The snapshot cannot establish why Word exposes this Pane, a safe child-document/caret relationship, or document protection state. A document-specific accessibility investigation is required before broadening recording eligibility. No Pane exemption, ancestor writability inference, macro, Office security change or COM insertion was added.

The current diagnostic does not report native class names or collapsed TextPattern selections. These remain metadata gaps for adapter work; the two reports must not be treated as sufficient evidence for a new insertion path. Existing Copy-only/blocked behavior is retained. The prior desktop trusted-RPC failure was not bypassed. No agent inspected or modified a Teams draft or Word document, sent a message, pressed Enter or recorded audio.

## Copy behavior

The main controller now guards concurrent Copy requests and waits for the native clipboard result. Success publishes Copied, keeps that feedback visible for 500 ms, then hides the overlay and clears its transcript. Failure preserves the transcript, reports the failure and allows retry. Close remains available. New sessions cancel pending dismissal; generation and request identity checks reject stale completions, including Close followed by a late result and an older completion while a newer Copy is pending. Repeated clicks during confirmation do not write again.

No renderer style, IPC contract or native clipboard implementation changed. Restart the development app to load the controller change; the existing installer does not include it.

## Verification

- Nine new diagnostic tests use real synthetic subprocesses, never UI Automation: chunked JSON, empty output, three invalid-report cases, failed exit with private stderr suppressed, excessive output, timeout and missing executable.
- Seven new Copy tests cover delayed confirmation, repeated clicks, both failure forms and retry, timer cancellation, late completion after Close/new session, and overlapping old/new requests.
- Full Vitest after production build, with `TYPEEASE_TEST_BUILD=1`: **947 passed, three live cases skipped**, 52 files.
- Native tests: **220 passed**; 13 desktop clipboard cases excluded using the direct PowerShell filter. Native source and shared helper were unchanged.
- Production build, both TypeScript checks and zero-warning lint passed.
- Actual `npm run dev` launch with an isolated profile passed 22 checks, including renderer/preload/helper, duplicate-instance rejection, close/restore and graceful app/helper exit. The actual voice renderer displayed Copied and dismissed after confirmation; failure/retry, duplicate Copy and explicit Close passed. The controller was transpiled from current source and attached to the real renderer/preload through test-only IPC wiring; clipboard results were mocked. No real clipboard, microphone or provider call was exercised. The screenshot was visually inspected.
- The command sandbox caused the known Electron ACL startup failure. The same isolated QA passed outside that sandbox without changing ACLs or disabling Electron sandboxing.

Raw QA files remain ignored under this stage's evidence directory. These checks do not establish physical clipboard behavior or external-editor compatibility. No installer rebuild, commit, staging, push, publication or Stage 13C was performed.
