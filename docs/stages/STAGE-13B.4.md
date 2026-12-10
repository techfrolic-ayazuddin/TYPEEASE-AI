# Stage 13B.4 — Teams and Word voice adapters

8 December 2026; diagnostic follow-up updated 9 December 2026. Implementation and automated checks completed, but updated owner diagnostics still reject Teams and have not captured Word. Required compatibility remains unresolved. Neither editor is marked fixed. No installer rebuild, commit, push, publication, deployment or Stage 13C work.

## 1. Teams native adapter

`UiaVoiceEditor` requires the exact focused, enabled, non-password, writable element, its runtime identity, one collapsed selection, and a document range enclosed by that element or a verified descendant within four parent steps. The selection owner must be that exact editor. Each node in the owner-to-editor path must be in the same renderer process, enabled, non-password and have runtime identity; parent/sibling/unrelated owners, cycles and unverified nodes are rejected. It does not read a parent page or conversation. When TextPattern2 is available, its active caret must match the selection endpoints. Otherwise, the collapsed TextPattern selection supplies the insertion point, as specified by [GetSelection](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationclient/nf-uiautomationclient-iuiautomationtextpattern-getselection).

The session retains a range clone, identity and bounded prefix/suffix snapshots. Endpoint, caret, identity and surrounding-text checks must pass before insertion. No UIA SetValue or whole-composer replacement is used. Unsupported providers and noncollapsed selections retain Copy fallback.

## 2. Teams host and renderer ownership

A different renderer PID is permitted only when the focused element's nearest window-bearing ancestor and the native focused HWND belong to that renderer and have the original foreground host as their root. The renderer must pass the blocked-process filter. Runtime identity, native focus HWND, renderer PID and host identity are rechecked. An unrelated renderer or outside window is rejected.

The owner's earlier report proved a writable Chrome Edit and hosted ownership. The old adapter rejected the differing process. That report did not prove a collapsed caret, document-range ownership or native focus class; schema 2 adds those checks.

## 3. Teams actual insertion result

Before this change, the owner reported recording/transcription working and automatic insertion falling back to Copy. No actual Teams insertion was performed during this stage. Computer Use could not connect because its trusted RPC service was unavailable; no bypass was attempted. No conversation history or personal draft was read, and no message was sent. Acceptance is restricted to the specifically authorized empty, disposable, unsent self-chat composer.

After rebuilding, the owner supplied schema 2 twice with `controlType: Document`, `valueReadOnly: true`, no single selection, `editorOwnsDocumentRange: false` and `adapterCandidate: none`. Hosted/native ownership passed, but the result was `read-only-field`. This differs from the earlier writable Edit sample. Source inspection confirms the probe asks UIA directly for FocusedElement; it does not substitute an ancestor Document. These results do not establish whether Teams is exposing a different focused surface or failing to expose the composer's caret. No app-name bypass or search through conversation content was added. The owner subsequently confirmed that the blinking caret remained inside the empty composer throughout the countdown. This is a discrepancy between visible caret and accessibility focus; the evidence does not justify blaming an unfocused composer or overriding the read-only flag.

The previous probe took only one UIA snapshot. Schema 3 adds three fresh focused-element observations with two 500 ms settling intervals and a bounded [MSAA accFocus](https://learn.microsoft.com/en-us/windows/win32/api/oleacc/nf-oleacc-iaccessible-get_accfocus) comparison. It starts at the verified native focused HWND, follows only the reported focused object or child ID, and checks ownership and protected/disabled state at each step. It reads fixed role/state metadata, not text, names or values. There is no child enumeration, hit-testing or conversation search. Runtime comparisons are booleans; raw identities are not output. The initial read-only result and adapter candidate remain unchanged even if a later sample differs.

This can distinguish a persistent UIA result, an observed change over time, or disagreement with MSAA. Four subsequent owner schema 3 reports captured `windowsterminal.exe` and stopped at `sensitive-process-blocked`, with no UIA/MSAA observations. The owner was unsure whether Teams stayed foreground during one run. These reports do not explain the earlier visible-caret discrepancy or establish a cause for the Terminal captures.

The diagnostic now accepts `npm.cmd run voice:diagnose -- --teams`. It samples only the foreground app identity every 250 ms, waiting up to 45 seconds for the same Teams HWND/PID to be observed for two seconds. It then rechecks that identity before the existing probe. Leaving Teams or changing the window resets the wait. It does not activate Teams or inspect other apps' controls. A timeout reports `target-not-observed` or `target-not-stable`; `targetWait` includes elapsed time, observation count, whether Teams was seen, and a fixed foreground category without arbitrary app names. Matching Teams only starts diagnostic checks and never grants eligibility. The original countdown mode remains available. The owner subsequently supplied a successful acquisition report: Teams was observed after 10,955 ms across 43 observations. It exposed a focused writable Chrome Edit, one collapsed selection, verified hosted/native ownership and `Chrome_WidgetWin_1` native focus. `editorOwnsDocumentRange` remained false and no adapter was selected. `focusEvidence: not-probed` is expected because the read-only Document trigger was absent. No accessibility flags, app settings or recording/insertion rules were changed.

Source inspection found that the reported `native-focus-process-mismatch` came from the old standard Win32 adapter, even when the hosted UIA ownership checks passed. The diagnostic now reports `editor-document-range-unverified` for this case. The boolean currently tests exact runtime identity equality, not all possible containment relationships. [GetEnclosingElement](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationclient/nf-uiautomationclient-iuiautomationtextrange-getenclosingelement) may return a descendant of the text provider, so a mismatch alone does not prove that the range is the parent conversation. Additive `rangeEvidence` reports document collapse, selection containment and enclosing-element relationships using at most four same-process, enabled, non-password parents in each direction, with focus checks before and after. There is no text read, child enumeration or range mutation. The live relationship remains unknown; the strict insertion guard is unchanged and the next owner report is pending.

On 9 December, the owner supplied the rebuilt range diagnostic. Teams acquisition succeeded after 13,423 ms and 53 observations, but UIA returned an enabled Chrome Pane with `keyboardFocusable: false`, `hasKeyboardFocus: false`, no TextPattern/ValuePattern and unknown writability. Hosted/native ownership passed. The result was `focused-control-disabled-or-unverified`; both comparison sections remained `not-probed`. The enabled flag is true: the rejection concerns unverified focus, not a disabled control. This report cannot explain the earlier writable Edit range mismatch or establish whether the Pane was transient.

Source inspection confirms that Teams acquisition observes window identity, not composer focus, and that the existing focus comparison covered only read-only Documents. The follow-up extends that comparison to an owned, enabled, non-password Chrome Pane lacking focus or text support. It keeps the same three fresh observations, two 500 ms intervals, bounded MSAA chain and seven-second deadline. Samples now include focusability, enabled state, framework, identity availability, range writability and selection collapse. If a later sample independently verifies a writable focused collapsed selection, it can include its own `rangeEvidence`, with the same ownership and before/after focus checks. It does not replace the initial rejection or adapter candidate. Disabled/unknown enabled samples stop the trace. No production recording or insertion code changes, content reads, child searches, activation or input were added.

The latest owner report on 9 December acquired Teams after 36,396 ms and 140 observations. It exposed a writable focused Chrome Edit, one collapsed selection, verified host/native ownership, a document enclosing element that is a descendant of the editor, and a selection enclosing element equal to the editor. The selection was within the document range. This identifies the exact-equality guard as the blocker for that sample; it does not establish insertion, clipboard restoration or Undo.

The production range guard now accepts the exact editor or a descendant whose parent chain reaches that same editor within four steps. Every node must have a runtime identity and be in the same renderer process, enabled and non-password. Cycles, unknown state, parent/sibling/unrelated owners and excessive depth fail closed. The selection enclosing element must equal the editor, its range must be collapsed and contained within the document, and foreground/native focus/host ownership/focused identity must remain valid before and after validation. This proof runs before any text read and is repeated after the bounded prefix/suffix snapshot. Writability, TextPattern2 caret checks when offered, original caret, session identity, clipboard ownership and post-insertion checks remain required. No child enumeration, app-name bypass, SetValue or replacement of the whole composer was added.

The metadata probe shares this guard and adds `editorRangeScopeVerified`. `editorOwnsDocumentRange` retains its historical exact-identity meaning, so it may remain false while scope verification passes. A `hosted-uia-text` candidate still requires the full recording/insertion session checks; diagnostics always return `insertionAuthorized: false`. Follow-up focus observations remain evidence only and cannot promote a target.

## 4. Word document-control investigation

The owner's report exposed a focused Win32 Pane without TextPattern or ValuePattern and with unknown writability. That alone cannot authorize recording.

Approach A: schema 2 inspects metadata on at most four same-process ancestors, reporting control type, focus and TextPattern availability. It reads no names/text and searches no document siblings. A nearby Document is never promoted to the target. The actual hierarchy still needs an updated owner diagnostic.

Approach B: the adapter resolves only the verified native focused `_WwG` window through the documented [AccessibleObjectFromWindow / OBJID_NATIVEOM](https://learn.microsoft.com/en-us/windows/win32/api/oleacc/nf-oleacc-accessibleobjectfromwindow) mapping to Word Window. It never starts Word.

## 5. Word native adapter

`WordVoiceEditor` verifies process, root host, native focus class, Window.Hwnd and active Window COM identity. The window's Document, active Document and Selection.Document must agree. Selection must be active; the document must be writable and [unprotected](https://learn.microsoft.com/en-us/office/vba/api/word.document.protectiontype); Protected View must be absent; and the window must have one pane. Content controls and form fields are rejected because independent range protection is not established.

Insertion also requires a collapsed main-story caret, no tracked revisions/tables/fields/inline shapes, and a bounded snapshot whose Word positions agree with UTF-16 lengths. Document/pane identities and prefix/suffix are revalidated. Positively writable documents outside the insertion contract can record with Copy-only output. Unknown writability blocks recording.

COM only verifies state. Insertion uses one guarded native Ctrl+V; there is no COM text assignment, macro, administrator access or Office security change. Formatting and native Undo still need real Word acceptance. Acquired COM objects and retained identities are released on their STA. Caller timeouts fail closed; a stuck provider leaves at most one background worker until it returns or the helper restarts. Timed-out work can only read and cannot paste later.

## 6. Word actual recording and insertion result

The previous result was `editable-range-unverified` before recording. New actual recording, transcription, insertion, formatting and Undo remain pending in a blank unsaved document. Compilation and guard tests do not establish live COM interoperability.

The owner's second schema 2 report identified `windowsterminal.exe` and `sensitive-process-blocked`; Word NativeOM was not probed. It supplies no new Word evidence.

## 7. Other editor findings

Standard Win32 Edit and modern Notepad remain the first-choice native adapters. Verified UIA text editors and hosted editors can use the new capability-based path. Ambiguous insertion targets remain Copy-only; password, read-only, blocked and unverified recording targets remain rejected. There is no new Gmail, WhatsApp, Outlook, VS Code, Chrome or Edge acceptance claim. The [local browser fixture](../fixtures/voice-editors.html) supports separate textarea and contenteditable tests.

## 8. Copy auto-dismissal

Controller tests pass for one pending Copy, confirmation only after native success, Copied feedback with 500 ms dismissal, failure retention/retry, cancellation, and stale response/timer rejection. The actual development overlay passed duplicate-click, pending, failure, retry, visible Copied, dismissal and Close checks with a mocked clipboard. Physical native Copy acceptance remains pending; the owner's clipboard was not used.

## 9. Notepad regression

The owner previously reported Notepad working. Its addressed WM_PASTE adapter and identity/text/caret checks are preserved; existing native/application tests pass. New physical recording, Unicode/multiline insertion, clipboard restoration and Undo were not tested.

## 10. Safety and clipboard verification

Foreground host/PID, selected-app policy, auto-insert opt-in, runtime/control identity, password/read-only rules, original caret/text, held-key vetoes and stale-session rejection remain required. Snapshots stay in session memory, bounded to 16,000 characters; insertions must remain within that verification bound. Diagnostics read no text, values, titles, clipboard, credentials or audio and always return `insertionAuthorized: false`.

The paste transaction now rechecks clipboard sequence after slow validation. A change prevents paste, and restoration does not overwrite a newer clipboard owner. Tests exercise this race and existing restoration policy with fakes. Immediately before one Ctrl+V batch, the new adapters recheck session, modifiers, host/native focus and clipboard ownership. They never activate a window, send Enter/Send, retry a paste or automatically undo an uncertain result. Post-checks require the exact transcript between the original prefix and suffix.

SendInput cannot atomically verify focus and insert. A control/focus change in the final interval remains a platform limitation. Original/final caret checks detect changed endpoints; moving away and back to exactly the same caret within the host is not continuously tracked. An uncertain post-check retains Copy even if the editor accepted the paste: inspect the disposable target before manually pasting again. Physical clipboard restoration and Undo remain pending.

## 11. Defects addressed

- Added a verified hosted-editor path instead of rejecting solely on differing PID. The latest correction verifies bounded descendant range ownership, addressing the exact-equality rejection observed in the owner report.
- Added positive Word NativeOM verification for the focused Pane case, without blanket Word eligibility.
- Closed the clipboard-change window during slow validation.
- Extended metadata diagnostics with caret, native-focus, document ownership and Word failure evidence; explicit Windows pipe transport is retained. The schema 3 follow-up adds bounded UIA/MSAA focus comparison for the owner-confirmed visible-caret discrepancy and an explicit Teams foreground wait after repeated Terminal captures. The range follow-up adds bounded enclosing-element relationships and corrects misleading native-adapter reasons when hosted UIA ownership passes.
- Added a development fixed transcript for insertion testing without paid requests.

These are implementation changes, not real-editor acceptance claims.

## 12. Files modified

- Native voice directory: new `VoiceFocusDiagnostics.cs`, `EditorSnapshot.cs`, `UiaVoiceEditor.cs`, `WordVoiceEditor.cs`, `VoiceEditorSession.cs`; updated `VoiceHold.cs`, `VoicePaste.cs`, `VoiceDiagnostics.cs` under `native/TypeEase.Agent/src/TypeEase.Agent/Voice/`.
- Native tests: new `VoiceFocusDiagnosticsTests.cs`, `VoiceEditorTests.cs`, updated `VoiceDiagnosticsTests.cs` under `native/TypeEase.Agent/tests/TypeEase.Agent.Tests/`.
- Application: new `src/main/voice/development-fixture.ts`; updated `src/main/index.ts`, `scripts/voice-diagnose.mjs`.
- Tests: new `tests/unit/voice-development-fixture.test.ts`; updated `tests/unit/voice-diagnose.test.ts` for schema 3 transport.
- Documentation: this report, `AGENTS.md`, `README.md`, `docs/architecture.md`, `docs/USER-GUIDE.md`, `docs/compatibility-matrix.md`, `.gitignore`, `docs/PUBLIC-FILES.json`.

Local QA scripts, logs, screenshots and profiles remain excluded. Prior dirty work, SDD exports, diagrams, GIFs, settings v5, helper 0.6.0 and protocol v4 are preserved. No dependency change was needed.

## 13. Exact automated results

| Command / check | Result |
| --- | --- |
| `npm.cmd run build` | Passed; both TypeScript checks and production bundle |
| `npm.cmd run lint` | Passed, zero warnings |
| `$env:TYPEEASE_TEST_BUILD='1'; npm.cmd test -- --reporter=dot` | 53 files passed; 954 tests passed, 3 live tests skipped |
| `tests/unit/voice-diagnose.test.ts` within the full suite | 11 passed |
| `dotnet build native/TypeEase.Agent/TypeEase.Agent.sln --no-restore --nologo -v q` | Passed, zero warnings/errors |
| `dotnet test native/TypeEase.Agent/TypeEase.Agent.sln --no-restore --nologo --filter 'FullyQualifiedName!~ClipboardVaultTests&FullyQualifiedName!~ReplacementClipboardTests' -v q` | 308 passed, 0 failed; 13 desktop clipboard cases excluded |
| `npm.cmd run native:dist` | Passed separate native publish; no installer built |
| `npm.cmd run native:build` | Passed normal development publish after owner exited |
| Documentation/public inventory checks | 466 public files, 264 relative links, 54 ignore checks, 30 diagram pairs and 25 GIF metadata records; no problems; original dirty paths and unstaged index preserved |

The 19 added native cases cover Word eligibility/protection, changed target/document/pane/caret, Unicode/multiline prefix/suffix verification, bounds, clipboard race, sanitized metadata, provider failures and timeouts. Existing hosted-ownership, Notepad, clipboard-policy and Copy suites passed. Five new application tests cover fixture opt-in, packaged disablement, fixed multilingual output, unsupported mode/output and cancellation. The diagnostic follow-up adds 14 synthetic native cases covering observation bounds, changed focus, protected/unknown/unowned targets, focused-child-only traversal, traversal limits, COM acquisition release and sanitized provider failures. The Teams-wait follow-up adds eight native cases for exact arguments, stable identity, window changes, interrupted focus, bounded timeout, sanitized categories and unchanged elevated-target rejection, plus two launcher cases for mode selection and preserved countdown behavior. The range-diagnostic follow-up adds 13 native cases for accurate UIA rejection reasons, same/descendant/ancestor relationships, protected and unverified nodes, bounded traversal including cycles, sanitized provider failures and non-authorizing serialized metadata. The Pane follow-up adds 19 native cases covering the new comparison trigger, a synthetic Pane-to-Edit transition with range metadata, preservation of the initial rejection, range-read denial for unverified/protected/read-only samples, disabled-state stopping and sanitized provider errors. The containment correction adds 15 native cases for exact and descendant owners, ancestor/sibling/unrelated selection rejection, out-of-document endpoints, missing identities, protected/unknown/foreign-process nodes, depth/cycle limits, changed focus, provider failure and stopping before endpoint inspection for protected owners. None of these synthetic tests exercises real Word COM, Teams UIA or Teams MSAA. NuGet restore needed execution outside the network-restricted command sandbox.

## 14. Development launch verification

Before the diagnostic-only follow-up, separate-output launch/restart passed with a temporary profile, the adapter helper DLL, real Electron/Vite renderer/preload, persistent synthetic settings, duplicate-instance rejection, tray hide/restore and graceful helper shutdown. Network/startup writes were blocked and voice/detection disabled. The first sandboxed attempt failed before window creation due to Electron runtime ACL access; the same check passed outside the command sandbox without ACL changes or disabling Electron's sandbox.

Normal `npm.cmd run dev`, including predev, then passed fresh launch and restart after the owner exited. Both runs used the default `resources/native/TypeEase.Agent.exe`, with no helper override, and matched its DLL to that Release build: SHA-256 `c7fef1818153d1b46de6b1608c1545bcc5ae65d9dc194a72f2a0916bc19c9b29`. Both exited cleanly with no surviving QA helper, provider calls or startup writes. The owner instance was not terminated by the agent. Evidence is local under excluded `docs/evidence/STAGE-13B.4/`.

After the owner exited again, the schema 3 diagnostic helper was published to `resources/native` with `dotnet publish -c Release --no-restore`. Its DLL matches the Release output, SHA-256 `c22850345feda1183ddb01ae1e3bd6a1dee3b79bec9e8eea7091bf62c4fb0a96`. The launch checks above used the earlier adapter build; no new launch or real-editor success is claimed for this diagnostic follow-up. Build/typechecks/lint, all 952 application tests and 253 native tests passed for that initial follow-up. The subsequent Teams-wait helper was published with no running helper locking the output; its DLL matches Release output, SHA-256 `eb318ebec367476aa4fb6ee20e987aa5ff760bc209144faf95a509e4d2d97398`. Build/typechecks/lint, 954 application tests and 261 native tests pass for the Teams-wait follow-up. No new application launch or real-editor acceptance is claimed.

The range-diagnostic follow-up was published to `resources/native`; its DLL matches the Release output, SHA-256 `a561a55125d0f672eaaeedc2c47a58c876cb962a473e27b593604b833fe58705`. Build/typechecks/lint, 954 application tests (three live cases skipped) and 274 native tests (13 clipboard cases excluded) passed. This update changes diagnostic evidence and failure reasons only. No new application launch or real-editor acceptance is claimed.

On 9 December, the Pane focus-comparison follow-up was published to `resources/native` with no running helper locking the output. Its DLL matches the Release output, SHA-256 `8c582b2cf0721f1e6839d504e03c8c63faa23fe00afc24476a6178965d416ab9`. Build/typechecks/lint, 954 application tests (three live cases skipped) and 293 native tests (13 clipboard cases excluded) passed. The initial native compile found an ambiguous endpoint enum import; it was corrected before the successful build and tests. This diagnostic-only update has no new application launch or live editor acceptance claim.

The subsequent containment adapter was published to `resources/native`, with matching Release DLL SHA-256 `58719da67babcdfffe4c07c03a1d4270b0925c40d07bbc4afd56fdb05af9d3ed`. Build/typechecks/lint, 954 application tests (three live cases skipped) and 308 native tests (13 desktop clipboard cases excluded) passed. Actual normal `npm.cmd run dev` fresh/restart checks loaded this default helper using an isolated profile, preserved synthetic settings and exited cleanly without surviving QA helpers. Voice/detection were disabled; no network calls or startup writes occurred. The first command-sandbox launch failed at Electron runtime ACL access before producing a window; the same check passed outside that command sandbox without changing ACLs or disabling Electron security. No external editor, microphone or clipboard acceptance is claimed. Local evidence is in the containment-prefixed logs and reports under excluded `docs/evidence/STAGE-13B.4/`.

The existing installer remains 180,021,817 bytes with SHA-256 `cc3133b3eba20ce3502c2dc3b3483a1dbc495d6e9cf4b04d407002b6c082324b`. The dependency lockfile hash also matches the stage baseline.

## 15. Owner acceptance checklist

For the current Teams investigation, run the following command from TypeEaseAI. Within 45 seconds, click directly inside the empty authorized self-chat composer, confirm a blinking caret and keep it focused for 10 seconds after clicking. The probe waits for Teams before inspecting it:

```powershell
npm.cmd run voice:diagnose -- --teams
```

Expect `schema: 3`. This repeat verifies the new shared containment guard: return `editorRangeScopeVerified` and `adapterCandidate`. For the same valid descendant case, scope verification should pass even if `editorOwnsDocumentRange` remains false. This is not an insertion test. Return the full report, including `targetWait`, `rangeEvidence` and `focusEvidence` with its repeated `samples` (including their own `rangeEvidence`) and `msaa` chain. A wait failure is useful evidence too. The original target metadata remains useful: `selectionCollapsed`, `editorOwnsDocumentRange`, `nativeFocusClass`, `nativeFocusOwnershipVerified`, `adapterCandidate`, `wordWritable`, `wordReason` and `focusAncestors`. Do not press the voice shortcut during the probe; it neither records nor inserts. Word still needs a separate blank-unsaved-document report using `npm.cmd run voice:diagnose -- 12`, keeping Word focused for seven seconds beyond the countdown.

For insertion acceptance, exit TypeEase and start the fixture-enabled development app:

```powershell
$env:TYPEEASE_VOICE_FIXTURE='1'
npm.cmd run dev
```

Explicitly enable Voice Typing/auto-insert, choose Original + Preserve, and permit the test app under any selected-app restriction. Use the held shortcut, not the manual Voice drawer. Microphone capture still occurs, but this fixture returns the following transcript without a transcription or writing-provider request:

```text
TypeEase insertion test.
नमस्ते — مرحبا — café 😀
```

Packaged builds ignore this flag. Other mode/output choices are rejected. The manual Voice drawer remains the normal provider path. Use only disposable content.

| Target | Recording | Real transcription | Auto insertion | Clipboard restore | Undo |
| --- | --- | --- | --- | --- | --- |
| Notepad blank | Prior owner success; new test pending | Prior general success only | Prior owner success; new test pending | Pending | Pending |
| Authorized empty Teams self-chat | Prior owner success | Prior owner success | New adapter pending | Pending | Pending |
| Word blank unsaved document | Previously blocked; new test pending | Pending | Pending | Pending | Pending |
| Chrome local textarea | Pending | Pending | Pending | Pending | Pending |
| Chrome local contenteditable | Pending | Pending | Pending | Pending | Pending |

For each, hold/release the shortcut with a short synthetic utterance. Confirm the fixed transcript appears once at the original caret with Unicode/line breaks and surrounding synthetic text intact. Seed the clipboard with disposable text and check restoration by pasting into a separate scratch editor. Ctrl+Z once should undo only the insertion. Fixture results do not verify real transcription quality.

In Teams, use only the authorized self-chat; never press Enter/Send, open other conversations or modify existing drafts. Word must be blank and unsaved. Chrome tests use the repository's local fixture, separately for textarea and contenteditable. Also check noncollapsed-selection/changed-caret Copy fallback and read-only/password denial in disposable controls.

Copy acceptance: confirmed success must show Copied then dismiss after about 500 ms. Failure retains the transcript. A newer session must survive an older response/timer. Verify copied text in scratch content. Inspect an uncertain insertion before manually pasting to avoid duplicates.

After testing, exit TypeEase and clear the fixture flag before normal launch:

```powershell
Remove-Item Env:TYPEEASE_VOICE_FIXTURE
npm.cmd run dev
```

## 16. Remaining technical blockers

The latest Teams report establishes descendant document ownership, a same-element selection owner and contained collapsed selection for a writable focused Edit. The exact-equality rejection is corrected with bounded ownership verification, but the new guard and actual insertion still need live acceptance. Earlier read-only Document, unfocused Pane and Terminal captures remain separate observations; their cause is not established. Word `_WwG`/NativeOM is still untested because the latest second report captured Terminal. UIA hierarchy and live COM behavior cannot be proved by synthetic tests. Complex Word documents, split panes and protected/ambiguous ranges are outside the insertion contract. A stuck provider can require a helper restart. Actual clipboard restoration, formatting, Undo, microphone behavior and editor insertion require owner acceptance because trusted desktop RPC is unavailable. No personal draft, owner clipboard, credential or paid provider was used in this stage's QA. The unchanged installer does not contain this implementation.

## 17. Final verdict

**FAIL — required Teams and Word compatibility remains unresolved.** The adapters and development checks pass. The latest live Teams report identifies a descendant document range owner; the updated containment guard addresses that rejection but has not yet passed owner insertion, clipboard and Undo acceptance. No new Word target result is available. This supersedes the provisional implementation-only PASS WITH WARNINGS assessment. Teams and Word are not marked fixed. Further acceptance requires verifying the updated Teams guard/insertion and obtaining Word evidence; the safety checks remain intact. Stop for owner review; no installer rebuild or Stage 13C.
