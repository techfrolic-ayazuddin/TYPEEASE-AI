# Bug-fix case studies

## BUG-001 · Selected-text Apply loses its origin

The result popup can take foreground focus while the originating selection changes. Codex traced the capturing and applying paths. It guarded Apply with the recorded origin and current target evidence, with Copy available when the change cannot be safely applied. Deterministic tests cover stale selection and clipboard-helper decisions. Native clipboard-interactive scenarios were excluded from the 13C rerun. DEV-001, TEST-002.

## BUG-002 · Model menu clipped in the popup

The owner reported a model dropdown clipped by the popup layout. Position and visible area are independent of the menu contents when an ancestor clips overflow. Codex used the existing shared dropdown portal and viewport-aware positioning. The UI mockups illustrate controls and layout. The pack has no independent, cross-DPI physical acceptance result for this defect. DEV-002, MEDIA-001.

## BUG-003 · Custom Instructions interrupts editor focus

Entering instructions introduces a deliberate focus transition. Treating that transition like any editor switch discards a legitimate origin, while ignoring focus changes can use a stale target. Codex tracked the approved popup interaction and invalidated the origin on unverified changes. Synthetic regressions verify guarded state transitions. Real insertion for each external app remains separately scoped. DEV-001, TEST-002.

## BUG-004 · Short taps and late voice session events

A tap, early key release or delayed native reply can race microphone preparation. Codex addressed timing and terminal-state cleanup in the Push-to-Talk controller and kept Tap and Hold behavior distinct through settings and tests. Test paths exercise the session lifecycle. Physical mic behavior and first-hold acceptance are still open. DEV-003, TEST-004.

## BUG-005 · Teams and Word present different editor evidence

The owner saw an empty Teams composer with a blinking caret. UI Automation sometimes surfaced a read-only Document or unfocused Pane. A targeted run got a writable Chrome Edit with a collapsed selection. Later metadata placed the document owner inside the editor and the selection owner on the editor. Codex recorded the difference and used bounded renderer, focus and range checks. Word exposed a Win32 Pane without usable UIA text patterns, leading to a bounded Word native-object adapter. Tests cover legitimate relationships and rejection cases. Teams and Word automatic insertion remain unaccepted. HUMAN-001, HUMAN-002, TEST-003.

## BUG-006 · First hold reports a password field in Teams

The owner saw a password warning before Listening and sometimes reached Listening after several attempts. Codex split confirmed password evidence from uncertain focus evidence and inspected bounded pre-recording behavior. A later trace reached Copy-only, then canceled before Listening. The owner still reported a failed first hold in a later unpacked run. Password protection remains in force. Physical first-hold behavior is open. HUMAN-003, TEST-004.

## BUG-007 · Development launch and credential retention reports

The Stage 13B.2 investigation recovered a launch path affected by an Electron environment and distribution-path problem. Scripts now launch with the appropriate child environment and verify helper readiness. Separately, seeing a configured provider after reinstall can come from an existing data profile. A packaged launch with an isolated profile gave 12 unconfigured providers and no provider requests. These checks cover launch and packaged-profile behavior. Installed upgrade, data-retention behavior and uninstall still need physical validation. AUTO-001, SEC-002, REL-003.

## BUG-008 · Fixed Capture Selected Text chord conflicts

The default Ctrl + Alt + Space could be owned by another application. The owner requested recording a replacement, Save, Cancel and Reset to Default, immediate application, and persistence. Codex added validation and transactional registration. Ctrl + Alt + F10 was observed in the native verification. Unsupported chords, a Windows or app registration failure, and Push-to-Talk overlap preserve the previous working binding. Cancellation has no registration side effect. DEV-004, TEST-005.

See the [source evidence index](SOURCE-EVIDENCE-INDEX.md) for implementation and commands.
