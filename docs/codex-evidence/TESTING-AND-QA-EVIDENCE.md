# Testing and QA evidence

| Evidence | Stage | App passes | Native passes | Scope |
| --- | --- | ---: | ---: | --- |
| TEST-001 | 10.5A | 532 | 127 | Personalization, writing and current native suite. A timing failure in an earlier run was followed by a green run. |
| TEST-002 | 12 | 908 | 189 | Release hardening and synthetic performance checks. |
| TEST-003 | 13B.2 and 13B.4 | 931 → 954 | 220 → 308 | Development recovery and native Teams and Word checks. Stage 13B.3 reported 947 app and 220 native passes between these milestones. |
| TEST-004 | 13B.8 | 960 | 316 | Application and native regressions. Physical acceptance remained incomplete. |
| TEST-005 | 13B.15 and 13C | 998 | 335 | Current tests reproduced during evidence collection. Scope below. |

## Current commands and coverage

- App suite. `TYPEEASE_TEST_BUILD=1` with the repository test runner, 998 passed across 57 files and 3 live tests skipped. The production bundle, typecheck, and strict lint also passed.
- Native suite. Release tests with existing binaries, no dependency restore, and the filter excluding `ClipboardVaultTests` and `ReplacementClipboard`. 335 passed. The 13 clipboard-interactive cases were excluded before execution.
- Shortcut regressions. [Validation](../../tests/unit/capture-shortcut.test.ts) and [transaction handling](../../tests/unit/capture-shortcut-transaction.test.ts) cover normal registration, conflicts, cancellation semantics at the transaction boundary, failed changes and preserving a working binding.
- Release tests. The [distribution verifier](../../scripts/verify-distribution.mjs), packaged fresh-profile check and payload comparison cover the artifact layout and selected privacy checks. They have separate counts from the application suites.
- No live transcription request, hardware voice acceptance, or physical installation lifecycle was performed during the evidence review.

## Measured evidence

Stage 12 reported about 0.11% CPU in a short idle sample, 33.71–34.28 ms p95 for measured warm internal IPC/render segments, and 35.2 ms for a synthetic 10,000-row query. TEST-002 records those stage-local measurements. They do not cover cross-machine latency, end-to-end capture or overnight performance.

## Owner-supplied app outcomes

| Reported outcome | Editors in the Stage 13B.14 owner matrix |
| --- | --- |
| Working | Chrome and Notepad |
| Copy-only | Brave, Teams, Google Docs and Gmail |
| Failed | Firefox, browser ChatGPT, Word and VS Code |
| Untested | Edge, ChatGPT Desktop, WhatsApp Desktop and Outlook |

This matrix records an earlier owner-run build. Each context and app version affects behavior. Stage 13B.7 and 13B.8 also retain failed or incomplete first-hold acceptance. See [known limitations](KNOWN-LIMITATIONS.md) for the release boundary.

## Physical acceptance remaining

Run first-hold and automatic insertion with an empty authorized composer, a blank Word document, and an app with a verified insertion path on the final artifact. Verify microphone lifecycle and Copy fallback. Test clean install, upgrade and uninstall on an authorized Windows installation. Keep test text disposable and record results per app and build.
