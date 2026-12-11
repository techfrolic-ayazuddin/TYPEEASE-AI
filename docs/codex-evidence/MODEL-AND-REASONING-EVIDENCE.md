# Model and reasoning-effort evidence

Writing preferences and initial Manual Voice Typing used `gpt-6.1-sol` at `medium`. The writing checkpoint recorded 532 Vitest passes. Final release verification used `gpt-6.2-sol` at `medium` and matched all 405 compared payload files. Cross-boundary QA used `high`. The credential review used `gpt-6.1-sol` and found no configured credentials in the fresh profile. The Teams first-hold investigation used `gpt-6.2-astra` to trace Electron and native helper startup. The owner confirmed the failure on a later unpacked build, so first-hold acceptance stayed open. [Release verification](RELEASE-VERIFICATION.md) · [Human–Codex collaboration](HUMAN-CODEX-COLLABORATION.md).

## Recorded settings appendix

The table uses the recorded Codex `turn_context` model and effort at the matching user instruction. It covers selected turns. Settings can change within a session. Dates below are calendar dates in India for the listed turns. Session codes identify local records through sanitized excerpts in this pack.

| Task | Date | Model | Effort | Work and scope | Evidence |
| --- | --- | --- | --- | --- | --- |
| Stage 1 desktop foundation | 4 Dec 2026 | `gpt-6-luna` | medium | Initial Windows desktop implementation brief and staged architecture | SESSION-001, PROMPT-001 |
| Stage 10 language policy | December 2026, day unverified | `gpt-6.2-astra` | high | Input language and script checks for writing operations | SESSION-002, DEV-002 |
| Stage 10.5A writing rules and personalization | 7 Dec 2026 | `gpt-6.1-sol` | medium | Multiple renderer, provider and settings changes. 532 Vitest cases passed at checkpoint | SESSION-002, PROMPT-003, TEST-001 |
| Stage 10.5D manual voice | 7 Dec 2026 | `gpt-6.1-sol` | medium | Explicit recording, transcription, Copy and guarded insert design | SESSION-002, PROMPT-005, DEV-003 |
| Stage 10.5E.1 recording lifecycle | 7 Dec 2026 | `gpt-6-astra` | high | Latency and cancellation investigation across helper and Electron | SESSION-002, PROMPT-006, DEV-003 |
| Stage 10.5E.2 voice output language | 8 Dec 2026 | `gpt-6-astra` | high | Shared preference, separate provider roles and held workflow | SESSION-002, PROMPT-007, DEV-003 |
| Stage 11 installer engineering | 8 Dec 2026 | `gpt-6-astra` | high | Windows packaging, startup behavior and secure updates | SESSION-002, PROMPT-008, AUTO-004 |
| Stage 12 release audit | 8 Dec 2026 | `gpt-6.1-sol` | medium | Release gates and measured limits. 908 app and 189 native passes | SESSION-002, PROMPT-009, TEST-002 |
| Stage 13A documentation | 8 Dec 2026 | `gpt-6-sol` | high | SDD, architecture and workflow diagrams | SESSION-003, PROMPT-010, AUTO-005 |
| Stage 13B credentials and media | 8 Dec 2026 | `gpt-6.1-sol` | high | Fresh profile and installer isolation investigation | SESSION-003, PROMPT-011, SEC-002 |
| Stage 13B.2 development startup | 8 Dec 2026 | `gpt-6.1-sol` | high | Electron startup repair and isolated restart | SESSION-003, PROMPT-012, BUG-007 |
| Stage 13B.4 Teams and Word | 8 Dec 2026 | `gpt-6-astra` | high | UI Automation and NativeOM investigation. Physical acceptance remained open | SESSION-003, PROMPT-014, BUG-005 |
| Stage 13B.7 first-hold investigation | 9 Dec 2026 | `gpt-6.2-astra` | high | Native and renderer start path, owner-assisted failure repro | SESSION-003, PROMPT-015, HUMAN-003 |
| Stage 13B.15 release verification | 10 Dec 2026 | `gpt-6.2-sol` | medium | Final reproducible installer and isolated smoke verification | SESSION-003, PROMPT-017, REL-001 |
| Stage 13C evidence pack | 10 Dec 2026 | `gpt-6.2-sol` | xhigh | Correlation of historical records and evidence preparation | SESSION-003, OFF-001, REL-001 |

The early planning record displays `auto` and `none`. A resolved model and effective effort are unknown there. An additional Stage 1 instruction in the implementation record used the same model with high effort. The settings for the initial provider integration, individual stage subtasks and the exact standalone capture-shortcut request are unattributed here. Approval-review records are excluded from implementation attribution.

No owner-reported historical model selections or verified contemporary selection rationale were found for these turns. Retrospectively, multi-process voice and editor investigations called for reasoning across asynchronous focus and microphone failures. Stable release gates lent themselves to direct command execution and artifact checks. These observations describe task fit. The metadata records settings, and carries no basis for claims about cost, token use, relative speed or causation.

TypeEase's writing and transcription model selectors configure the product's providers. They are separate from the Codex execution settings above. See the [prompt index](PROMPT-EVIDENCE-INDEX.md) and [source evidence](SOURCE-EVIDENCE-INDEX.md).
