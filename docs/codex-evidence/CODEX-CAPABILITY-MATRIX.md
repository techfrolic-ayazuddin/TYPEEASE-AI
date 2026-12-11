# Codex capability matrix

These entries describe observed use in project records. Intended capabilities and attempted work are labeled separately.

| Capability | Work observed | Why it fit | Evidence and result |
| --- | --- | --- | --- |
| Context and instruction following | Read project instructions, staged requirements, existing code and tests | Keep stage boundaries and reuse project conventions | PROMPT-001, PROMPT-008, PROMPT-017. Scope and deployment limits are visible in stage reports. |
| Codebase exploration | Trace Electron preload, main and .NET helper paths, selected text and voice | Identify which boundary owned each failure | DEV-001, DEV-003, SEC-001. Diagram and implementation links are indexed. |
| Planning and design | Plan writing, language, personalization and voice stages | Break work across trust boundaries and keep changes reviewable | DEV-002, DEV-003, PROMPT-002 through PROMPT-006. |
| Editing and maintenance | Implement guarded desktop operations and requested shortcut changes | Change behavior through existing entry points | DEV-001 through DEV-004 and BUG-001 through BUG-008. |
| Shell and local execution | Run npm, dotnet, Git, PowerShell and distribution tools | Verify code and current artifacts using the actual workspace | TEST-002, TEST-005, REL-001 and REL-002. |
| Debugging and recovery | Capture launcher errors, scoped UIA metadata and first-hold traces | Distinguish focus, provider, lifecycle and installation causes | BUG-005 through BUG-007 and HUMAN-001 through HUMAN-003. |
| Test design and execution | Add regressions for specific failures and run sanitized suites | Exercise shortcut rollback, PTT flow, and native insertion guards without live activity | TEST-001 through TEST-005. |
| Documentation and evidence | Produce Markdown, diagrams, PDF, and traceable release notes | Give reviewers a way to verify claims across code, reports, and artifacts | DEV-006 and MEDIA-001 through MEDIA-004. |
| Packaging and audit | Build the Stage 13B.15 unsigned candidate and compare extracted payload | Establish release provenance and scope of fresh-profile checks | REL-001 to REL-003, SEC-002. |
| Human-in-the-loop workflow | Ask the owner to focus approved test editors, close a locked development helper, and report physical outcomes | Keep role boundaries clear where automation could not verify a real editor | HUMAN-001 through HUMAN-004. |
| Desktop Computer Use attempt | Tried to access the Windows surface for compatibility checks | Physical focus is outside normal code and unit-test coverage | Trusted RPC blocked the attempt. The owner supplied metadata instead. HUMAN-002. |
| Web source verification | Checked the organizer overview, challenge page, linked submission form and public repository | Verify requirements and artifact availability | OFF-001 through OFF-003 and GIT-001. Entrant eligibility needs separate confirmation. |

Model names and reasoning effort are based on turn evidence in the [model record](MODEL-AND-REASONING-EVIDENCE.md). The capability mapping makes no claim about organizer scoring or features that never ran.
