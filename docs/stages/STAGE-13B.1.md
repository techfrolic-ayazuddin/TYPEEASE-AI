# TypeEase AI — Stage 13B.1

Owner-review checkpoint, 2026-12-08. **FAIL**: Teams and Word automatic voice insertion remains unresolved. The completed recording-safety, overlay and settings changes do not establish external-editor compatibility. No commit, push, release, deployment or Stage 13C work was performed.

## 1. Executive Summary

Voice recording now requires explicit writable-range evidence for focused UIA text controls. Review/error overlays show full messages with labeled actions. Selected-app and writing-preference pickers use the existing themed menu. Automated checks and isolated packaged UI checks passed; actual editor acceptance could not run because the configured desktop RPC service was unavailable before any editor was inspected.

## 2. Confirmed Teams Root Cause

Source inspection confirms that `VoiceTarget` accepts standard Win32 Edit controls and the narrow Notepad RichEditD2DPT case. It requires a native control in the foreground process, bounded native text, exact caret/selection and stable identity. A Teams WebView composer has no implemented verified insertion adapter. Hosted-content selection ownership alone cannot authorize voice insertion. This explains the code's Copy-only boundary; the actual Teams composer, UIA tree and caret were not inspected, so no application-specific runtime root cause is claimed.

## 3. Teams Native Compatibility Implementation

The recording eligibility path checks focused control ownership, runtime identity, enabled/focusable state, password status and explicit writable evidence. It uses the focused control's own single TextPattern selection and, when offered, an active collapsed TextPattern2 caret contained in that selection. Readability or an ancestor's editable document cannot authorize recording. Missing, mixed or unsupported writable evidence fails closed. The existing hosted-content ownership check remains in place. No Teams insertion adapter, whole-composer replacement, SetValue, blind Ctrl+V or Send action was added. An eligible composer can record with explicit Copy; automatic insertion remains unavailable without the existing verified native target.

Microsoft documents the active flag for [GetCaretRange](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationclient/nf-uiautomationclient-iuiautomationtextpattern2-getcaretrange) and degenerate insertion ranges for [GetSelection](https://learn.microsoft.com/en-us/windows/win32/api/uiautomationclient/nf-uiautomationclient-iuiautomationtextpattern-getselection). These contracts informed the checks; they are not evidence of Teams support.

## 4. Actual Teams Self-Chat Test Results

Not performed. The required computer-use connection returned `Trusted RPC service is not configured: sky`, including the permitted retry/reset attempt. Desktop automation stopped. The authorized self-chat was not opened; its draft was not inspected. No synthetic transcript was inserted there. Composer identity, start/middle/end caret insertion, selected-text insertion, formatting, Unicode/RTL, focus changes, clipboard races, Undo and protection checks remain pending.

## 5. Confirmation That No Teams Message Was Sent

No Teams message was sent by this stage's work. No Teams window was automated, and no Enter, Send, draft replacement, chat navigation, account setting or owner file operation was performed. This states the agent's actions; it makes no claim about unrelated owner activity.

## 6. Microsoft Word Root Cause

The previous UIA read-only fallback treated Document controls as read-only when a writable ValuePattern was unavailable. A Word-style editable Document can expose TextPattern ranges without that ValuePattern, so the fallback could reject it before recording. This source-level rejection is confirmed. The actual Word provider and document were not inspected, so it is not claimed as the sole cause of the owner's observed failure. Separately, no verified Word caret insertion adapter exists.

## 7. Word Compatibility Fix

For voice eligibility only, a focused Document may establish writability through its own single range's explicit IsReadOnly=false attribute. If TextPattern2 is available, its caret must be active, collapsed and consistent with that selection. A read-only ValuePattern or range still vetoes eligibility. Unknown, password, protected and excluded targets remain blocked. Existing selection-capture behavior is unchanged. This is a conditional recording fix with Copy fallback; Word automatic insertion is still unresolved. No Word COM operation, document-wide edit or saved owner document access was introduced.

## 8. Browser and Other Application Results

Chrome/Edge local textarea and contenteditable, WhatsApp, Outlook and VS Code were not tested in actual editors. They retain capability checks and Copy-only fallback when a native insertion target cannot be proven. No app-name whitelist grants insertion. The desktop connection failure prevented the required real editor checks; no paid provider request or substitute mock compatibility result is claimed.

## 9. Capability-Based Compatibility Matrix

| Target | Recording | Automatic insertion | Actual Stage 13B.1 acceptance |
| --- | --- | --- | --- |
| Standard Win32 Edit | Existing editable-target checks | Existing narrow native adapter | Pending |
| Modern Notepad RichEditD2DPT | Existing editable-target checks | Existing narrow Notepad adapter | Pending; owner's working report kept separate |
| Teams composer | Only if owned focused writable range and policy checks pass | Copy-only; adapter missing | Blocked before inspection |
| Word Document | Explicit owned writable range; active caret when offered | Copy-only; adapter missing | Blocked before inspection |
| Chrome/Edge text fields | Same capability checks | Copy-only unless existing native target is proven | Pending |
| WhatsApp/Outlook/VS Code | Same capability checks | Copy-only without verified native target | Pending |
| Password/read-only/protected/unknown/excluded/elevated/own app | Blocked | Blocked | Automated rules only |

See the [compatibility matrix](../compatibility-matrix.md) for historical checkpoints and capability distinctions.

## 10. Caret and Clipboard Safety

No insertion eligibility was broadened. Existing HWND/PID/runtime identity, native class, original text, caret/selection, foreground, policy, release/modifier and timeout checks remain. The controller still revalidates the target before insertion; native paste checks the resulting text and selection. Clipboard snapshot/write/restore remains sequence-number guarded so a later clipboard owner is not overwritten. No clipboard test was run against the owner's desktop. The 13 native clipboard tests were deliberately excluded because they modify that desktop clipboard; pure ownership/controller tests ran. Actual clipboard restoration, race behavior and Undo acceptance remains pending.

## 11. Voice Overlay UI Fix

The 280×64 DIP listening waveform remains compact. Review/cancelled/error states expand to at most 440×192 DIP, clamped to the original display's work area, including negative monitor coordinates. They show the full message in a scrollable content area, a labeled Copy transcript action when text exists and Close. There is no unsafe Retry action. The window still uses nonactivating display behavior. Packaged dark/light screenshots and DOM layout checks passed at four display scales. Synthetic overlay messages bypass recording/transcription and establish no microphone or external-editor acceptance. Native nonactivation and multimonitor focus behavior remains unverified in physical use.

## 12. Selected Apps Dropdown UI Fix

Both native datalists were replaced with the shared themed MenuPopover. The picker searches friendly names and executables, shows disabled reasons, scrolls within a bounded viewport and supports arrows, Escape and outside pointer dismissal. Home/End retain text-editing behavior in search. Arrow Up from search reaches the last enabled item. Existing menu styles and tokens are reused. Actual packaged checks passed in light/dark themes at DPR 1, 1.25, 1.5 and 2.

## 13. Add App Button Verification

Add app requires loaded policy rows and a normalized valid executable; duplicates, locked/safety-blocked identities, explicit disabled overrides and the 100-entry limit are rejected. A valid Notepad choice enabled Add app and persisted in the isolated settings file. Duplicate Notepad and Command Prompt choices were disabled; an invalid path produced no selectable candidate. Search, removal, reset confirmation, cancellation, confirmed clear and per-app writing preference persistence passed in the packaged UI. An empty selected list and the existing restriction explanation were exercised. Existing policy tests passed; actual capture-policy enforcement in an external app remains unverified.

## 14. Gitignore Review

The explicit public-doc allow-list is retained. Added private patterns cover Visual Studio caches, crash dumps/Crashpad, this stage's QA profiles, local probes and private chat/transcript exports. The current report is explicitly allowed. A single future sanitized Codex Evidence Pack filename is reserved; no pack was created. Public source, native projects, runtime resources, migrations, icons, scripts, tests, safe fixtures, lockfile, workflow and approved documentation remain eligible. The publication check uses `git check-ignore --no-index -v`, interprets negation rules, audits current tracked/nonignored files and preserves the baseline dirty paths. All **48 ignore-rule checks passed**, including the original 33 cases and the reserved sanitized-pack filename. Raw evidence remains ignored.

## 15. Public Documentation Inventory

[PUBLIC-FILES.json](../PUBLIC-FILES.json) records the exact existing tracked and nonignored candidate files, with global user ignore rules disabled for reproducibility. It is a review inventory, not a publication authorization. It includes this report, approved documents, 30 Mermaid/SVG diagram pairs and all 25 GIF/poster pairs. No private QA screenshots, logs, profiles, raw sessions, build output or installer are included. Final inventory: **447 files**, including **128 documentation/media files**; **255 tracked files** were included in the current-file audit. No prohibited packaged user-data filename or unexplained credential-pattern finding was found.

## 16. README SDD Link Verification

README has a visible Technical Documentation section linking the actual relative PDF, Markdown SDD, architecture diagrams directory, user guide and compatibility matrix. All **248** current public Markdown relative documentation/media links passed checks for existing eligible targets. PDF and diagram assets remain eligible for tracking. No public link uses an absolute owner machine path. These files must still be included during any future authorized publication; nothing was pushed here.

## 17. Bugs Discovered and Fixed

- Document controls could be rejected solely for lacking a writable ValuePattern: voice now accepts explicit writable owned-range evidence.
- Unknown focused children could inherit an ancestor's readability: voice requires ownership and explicit writability of the focused range.
- Opaque native failure reasons and clipped overlay messages obscured the fallback: readable messages and expanded review/error layouts were added.
- Native datalists did not match the existing menu UI: both app choosers now use the bounded themed menu.
- Add app accepted insufficiently checked candidates: shared validation covers duplicates, invalid identities and blocked overrides, while still allowing valid additions to an empty restricted list.
- Arrow Up from search skipped the last menu option: keyboard positioning was corrected and checked in the packaged app.

Teams/Word automatic insertion was not fixed and is not included in this completed-fix list.

## 18. Exact Automated Test Results

Full `npm.cmd test -- --run`: **50 files passed; 922 tests passed, 4 skipped, 926 total; zero failures**. The four conditional live-provider skips already existed; no new skip or weakened assertion was added. No paid request was made. New tests cover candidate validation, readable target messages and overlay bounds/phase resizing. Strict TypeScript checks passed for node and web projects. ESLint passed with `--max-warnings 0`. Production Vite build, native publish, license collection, NSIS packaging and distribution verification passed. The final full JavaScript suite was rerun after the menu keyboard correction.

The isolated rebuilt packaged UI passed at DPR 1, 1.25, 1.5 and 2 with zero provider requests and zero startup registration writes. Each run passed **33 checks**, produced nine private screenshots, used a new temporary profile and exited normally. Internal synthetic events and overlay states do not establish actual editor/native-input compatibility.

## 19. Native Test Results

**200 passed, 0 failed, 0 skipped** among executed native tests. The command was `dotnet test native/TypeEase.Agent/TypeEase.Agent.sln --no-restore --nologo --filter 'FullyQualifiedName!~ClipboardVaultTests&FullyQualifiedName!~ReplacementClipboardTests'`. Thirteen desktop clipboard tests are outside that filter and were not run. Eleven new native cases cover writable Document/Edit/unknown-type decisions and failure-reason mapping. Existing hosted ownership, target matching, Notepad, safe paste and clipboard transaction logic tests remain passing. Native tests and shared helper publish completed successfully; network restore required sandbox escalation. Shared, distribution-publish and packaged helper DLLs have identical SHA-256 `fb541a10412f3c2a556dcda1d8da6ad67a2000fbd11d75e3cef4dca5d9788051`.

## 20. Actual Editor Acceptance Results

No actual Teams, Word, Chrome, Edge, WhatsApp, Outlook, VS Code or new Notepad acceptance test was performed. The desktop RPC connection failed before window inspection. No disposable external document/chat/browser page was created. No microphone session, transcript insertion, Send/Enter, physical focus-change, clipboard mutation or Undo test was attempted. Packaged TypeEase settings/overlay QA is actual app rendering with synthetic data, separately described above.

## 21. Updated Installer Path, Size and SHA-256

- Local artifact: `release/TypeEase-AI-Setup-1.0.0.exe`.
- Version/platform: **1.0.0, Windows x64**, per-user NSIS.
- Size: **180,021,817 bytes**.
- SHA-256: **`cc3133b3eba20ce3502c2dc3b3483a1dbc495d6e9cf4b04d407002b6c082324b`**.
- Authenticode: **NotSigned**. Production auto-updates remain disabled.

The installer was rebuilt after the final application change. Its 403 extracted payload files match all 403 files in the rebuilt unpacked application by relative name and SHA-256, with zero mismatches. The native DLL matches the rebuilt shared helper. After a whitespace-only formatter correction, all **35 freshly compiled output files** also matched the installer ASAR byte for byte; the installer still contains the latest application implementation. No installation or owner-app termination was performed. This is a local review build; clean-VM installation and signing remain pending.

## 22. Credential Isolation Verification

Every isolated packaged UI profile reported all 12 providers unconfigured, no masked keys, empty history/dictionary/instructions, no secrets file, auto-insert off and zero network requests. No owner profile or credentials were read. Production resource verification passed; the separate read-only audit scans reachable Git blobs, public candidate files, ASAR entries and packaged resource/runtime files for recognizable credential patterns and prohibited user-data filenames. Exact reviewed synthetic unit-fixture blobs are classified separately, never suppressed broadly. Pattern scanning does not prove the absence of arbitrary secret formats. The completed audit covered **392 reachable historical blobs, 447 current candidate files, 5,277 ASAR files, 331 extra resource files and 71 runtime files**. It found **zero prohibited entries and zero unexplained findings**. Four pattern findings were the exact previously reviewed synthetic unit-fixture locations.

Existing Windows safeStorage/user-profile persistence is separate from installer credential isolation. Reinstalling over the same owner profile can retain local settings; no user-data deletion was performed.

## 23. Documentation and Media Updates

Updated README, USER-GUIDE, SDD Markdown/PDF, compatibility matrix, architecture, IPC notes, AGENTS current-stage guidance, inventory, media manifest and recording plan. The SDD PDF was regenerated and all **27 pages** rendered and visually inspected; diagrams retain their existing architecture semantics. Protocol 4 and settings schema 5 are unchanged.

The selected-app and per-app-mode GIFs/posters were replaced with actual rebuilt packaged settings captures using disposable synthetic preferences. All 25 GIF/poster pairs remain; 16 mock popup clips keep their presentation labels and `compatibilityEvidence: false`. The collection totals 6,603,712 GIF bytes and 1,584,961 poster bytes. No Teams profile, contact, history, owner document or draft appears in these assets. No Teams/Word insertion demonstration or video was fabricated; no Netlify deployment was made.

## 24. Remaining Limitations

The required Teams/Word caret insertion adapter and actual acceptance remain unresolved. Conditional writable-range eligibility has not been verified against their live UIA providers. Browser and other editor acceptance, physical nonactivation/multimonitor behavior, microphone/transcription quality, clipboard races and Undo remain pending. Thirteen clipboard-mutating native tests were deliberately not executed. Four paid-provider tests remain conditionally skipped. The installer is unsigned; clean-VM installation and production updates are unverified. The official desktop connection must be restored before authorized editor testing can continue; no unsupported Windows automation fallback was used.

## 25. Files Modified

Stage-owned source/test changes: `UiaSelectionProvider.cs`, `VoiceHold.cs`, `VoiceTests.cs`, `AppsSection.tsx`, shared `MenuPopover.tsx`, new `selected-app-candidate.ts`, voice `overlay-window.ts`, `ptt-controller.ts`, new `target-message.ts`, voice renderer `main.tsx`/`voice.css`, `voice-overlay.test.ts`, `voice-ptt.test.ts` and new `stage13b1.test.ts`.

Stage-owned documentation/config/media changes: `.gitignore`, `AGENTS.md`, `README.md`, `docs/SDD.md`, SDD PDF and ignored generated print HTML, `docs/USER-GUIDE.md`, `docs/architecture.md`, `docs/ipc-protocol.md`, `docs/compatibility-matrix.md`, `docs/PUBLIC-FILES.json`, `docs/media-manifest.json`, `docs/MEDIA-RECORDING-PLAN.md`, this report and both selected-app/per-app-mode GIF/poster pairs. Shared helper, build output and installer were regenerated but remain ignored. Private scripts/logs/captures stay in ignored evidence. Earlier dirty files remain intact; the full Git diff also includes earlier-stage work.

## 26. Git Status

The initial 100 dirty paths were preserved. The index was initially empty and remains empty. No file was staged, committed, reset, discarded, force-added, pushed, released or deployed. Final Git short status has **103 entries**, including earlier dirty work; all 100 baseline paths remain. The final publication check reported zero problems across the 447-file inventory, 248 relative links, 30 diagram pairs, 25 GIF/poster pairs and 48 ignore cases. The candidate inventory does not grant approval to publish any file.

## 27. Final Verdict

**FAIL — Required functionality remains unresolved.** The automated and isolated UI checks support the completed changes, but Teams and Word automatic insertion is still unavailable and actual editor acceptance could not run. Stop for owner review; do not begin Stage 13C.
