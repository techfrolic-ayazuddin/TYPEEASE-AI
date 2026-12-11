# Source evidence index

Evidence IDs are stable within this pack. Public references point to reviewed work or source. Sanitized summaries preserve evidence when the originating record is private. Raw Codex session logs, attachments, local paths, diagnostics with sensitive context, profiles and per-file private audit outputs are excluded.

| IDs | Evidence and public route | Scope |
| --- | --- | --- |
| OFF-001 | [GeeksforGeeks organizer page](https://www.geeksforgeeks.org/build-with-codex) | Event, eligibility wording, workshop description and submission-window guidance. |
| OFF-002 | [Judging criteria mapping](JUDGING-CRITERIA-MAPPING.md) | Owner-supplied weights and lifecycle endpoints corroborated by the organizer’s challenge page and form. |
| OFF-003 | [GeeksforGeeks Build Challenge and form entry](https://www.geeksforgeeks.org/build-with-codex-access-code) | Official criterion names and weights, eight stage names, entry rules, deadline and fields. |
| SESSION-001 through SESSION-003 | [Model and reasoning evidence](MODEL-AND-REASONING-EVIDENCE.md) | Reviewed turn-level metadata from three local development sessions. |
| PROMPT-001 through PROMPT-017 | [Prompt evidence index](PROMPT-EVIDENCE-INDEX.md) | Faithful short excerpts and a labeled stage report entry. |
| DEV-001, SEC-001 | [Architecture](../architecture.md), [Apply sequence](../diagrams/selected-text-sequence.svg), [security diagram](../diagrams/security-boundaries.svg) | Native helper, IPC, origin and focus. |
| DEV-002 | [Script guard](../../src/main/language/script-guard.ts), [provider registry](../../src/main/ai/providers/registry.ts) | Language and script rules, provider abstraction. |
| DEV-003 | [Push-to-Talk controller](../../src/main/voice/ptt-controller.ts), [UIA editor inspection](../../native/TypeEase.Agent/src/TypeEase.Agent/Voice/UiaVoiceEditor.cs), [Word editor adapter](../../native/TypeEase.Agent/src/TypeEase.Agent/Voice/WordVoiceEditor.cs) | Recording lifecycle and guarded insertion targets. |
| DEV-004 | [Capture chord schema](../../src/shared/capture-shortcut.ts), [shortcut transaction tests](../../tests/unit/capture-shortcut-transaction.test.ts) | Validation, native registration and rollback. |
| DEV-005 | [Database diagram](../diagrams/database-er.svg), [user guide](../USER-GUIDE.md) | Local history, personalization, preferences and dashboard. |
| DEV-006 | [Software Design Document](../SDD.md), [diagram inventory](../diagrams/README.md) | Engineering records and diagrams. |
| TEST-001 through TEST-005 | [Testing and QA](TESTING-AND-QA-EVIDENCE.md) | Stage reports, current local test counts and scoped measurements. |
| BUG-001 through BUG-008 | [Bug-fix case studies](BUG-FIX-CASE-STUDIES.md) | Actual issues, corrective work and outstanding acceptance. |
| AUTO-001 through AUTO-005 | [Automation evidence](AUTOMATION-EVIDENCE.md) | Local scripts, invocations and execution scope. |
| HUMAN-001 through HUMAN-004 | [Human–Codex collaboration](HUMAN-CODEX-COLLABORATION.md) | Owner feedback, real-world observation and scoped diagnostics. |
| SEC-002, REL-001 through REL-003 | [Release verification](RELEASE-VERIFICATION.md) | Installer identity, payload and fresh-profile evidence. |
| MEDIA-001 | [Synthetic writing popup capture](../images/stage12-popup-synthetic.png), [writing walkthrough](../media/improve-writing.webm) | Actual application with fixture data and an offline mock provider for the writing walkthrough. |
| MEDIA-002 | [Provider setup capture](../media/ai-providers.png), [provider walkthrough](../media/ai-providers.webm), [voice settings capture](../media/voice-settings.png) | Real application settings with an isolated profile and synthetic preferences. |
| MEDIA-003 | [Media manifest](../media-manifest.json), [media inventory](../STAGE-13B-MEDIA-INVENTORY.md) | Asset-by-asset status, capture type and limits. |
| MEDIA-004 | [System diagram](../diagrams/system-architecture.svg), [recording state diagram](../diagrams/recording-state.svg) | Design diagrams. |
| GIT-001 | [Public repository](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI), [release verification](RELEASE-VERIFICATION.md) | Public history and verified release-source baseline. |

## Dates, provenance and judging crosswalk

The table below adds provenance and judging context. The lifecycle map links the official stage names to TypeEase work.

| Evidence | When | Verification status and source classification | Project activity and judging use |
| --- | --- | --- | --- |
| OFF-001 through OFF-003 | Checked 11 Dec 2026 | Official overview, challenge rules and linked form checked against the owner’s brief. | Requirements and submission scope across all criteria |
| SESSION-001–003, PROMPT-001–017 | 4–10 Dec 2026 for dated entries | Direct Codex turn evidence for selected entries. PROMPT-002 is stage-report backed. Public excerpts reviewed, with raw records private. | Requirements through release. Lifecycle, capability and model discipline |
| DEV-001–006, SEC-001 | Stage 1 through Stage 13A and corrective work | Current implementation and design documents checked. Individual change dates and original authorship vary. | Architecture, writing, native integration and release. Craft and originality |
| TEST-001–005 | Historical checkpoints through 10 Dec 2026 | Stage reports record earlier counts. App and native counts were reproduced on 10 Dec 2026. Owner editor outcomes carry separate provenance. | Testing and release. Lifecycle and engineering craft |
| BUG-001–008, HUMAN-001–004 | During implementation and corrective stages | Source, tests and stage reports support corrective work. Owner reports establish observed behavior where identified. Physical acceptance gaps remain. Public summaries omit personal editor and profile data. | Corrective debugging. Capability fit and engineering craft |
| AUTO-001–005 | Earlier stages through 10 Dec 2026 | Commands and artifacts backed by source and logs. Current checks reproduced where recorded. Raw output private. | Automation. Lifecycle depth and capability fit |
| SEC-002, REL-001–003 | Candidate built and verified 10 Dec 2026 | Artifact rehashed and payload matches reproduced. Fresh-profile checks and package scan stage-report backed. | Distribution. Working result and engineering craft |
| MEDIA-001–004 | Stage 12 and Stage 13B series | Media reviewed with provenance labels. Synthetic, mocked and illustrative views are identified. Public images omit owner data. | Product demonstration. Working result and problem fit |
| GIT-001 | Historical commits 5 and 7 Dec; source publication 10 Dec 2026 | Git-history verified. Source is public at `440de88`. The [release verification](RELEASE-VERIFICATION.md) relates it to the fixed build manifest and the published installer. | Implementation traceability. Lifecycle and working result |

The private local audit maps selected session labels back to original records and exact timestamps for an authorized reviewer. This index and the evidence pack contain the public summary.
