# TypeEase AI - Stage 13B

Date: 8 December 2026. Scope: credential verification, Teams voice investigation and public documentation/media preparation. No publication performed.

## 1. Executive Summary

PASS WITH WARNINGS. Credential isolation and installer/repository inspection passed within the stated scan limits. Retained connections come from the existing Windows user's local profile. Teams voice stays Copy-only because no verified composer/caret adapter exists. Documentation and 25 real-window GIFs are prepared; microphone, physical editor and complete workflow recordings remain pending.

No application source, native implementation, settings schema or protocol was changed in this stage. Existing work was preserved. No installer rebuild was needed.

## 2. Credential Storage Root Cause

Development and packaged builds normally resolve Electron userData to `%APPDATA%\typeease-ai`. Installing application binaries does not create another Windows user profile. NSIS uses a per-user install and retains data on uninstall. A reinstall therefore sees that user's earlier settings and encrypted secrets. `TYPEEASE_USER_DATA_DIR` is a development-only override; packaged isolation here used `app.setPath` before bootstrap through a local debugger harness.

[Main bootstrap](../../src/main/index.ts), [secret store](../../src/main/storage/secret-store.ts), [secret persistence](../../src/main/storage/secret-persistence.ts) and [packaging configuration](../../electron-builder.yml) were inspected. Keys are encrypted with Windows Electron safeStorage and stored separately from settings/history; no plaintext fallback is accepted. Only masked status reaches renderers. Voice transcription uses the separately configured OpenAI/Groq credential slots. Encryption alone was not used as packaging proof.

The owner's data folder was not read, copied, decrypted, modified or deleted.

## 3. Fresh-Profile Credential Isolation Results

The actual installer was extracted without installing it, then its executable was launched against a new temporary profile before store initialization. The harness pre-disabled selection/hotkeys and voice and reduced animations. These safety overrides mean enabled-state defaults and physical shortcut registration were not acceptance-tested. Provider, history, dictionary and instruction stores were not seeded.

All 12 providers were unconfigured, with no masked key or connected status. Both OpenAI and Groq transcription credentials were absent. History, dictionary and personal instructions were empty; personalization was off; auto-insert was off; no secrets file existed. The default provider was OpenAI and history retention was Forever. A selected default provider/model did not imply credentials. There is no dedicated onboarding wizard: the dashboard prompts for AI setup. A new user must enter their own supported key.

The packaged harness passed, exited gracefully and recorded zero intercepted cloud requests, zero startup registration writes and no errors. It used real IPC/UI in a test-instrumented process; it is not clean-VM installation acceptance. No paid request or microphone recording was made.

## 4. Installer Secret Inspection Results

Every one of the 403 extracted payload files matched the existing unpacked build by SHA-256. Packaging rules, ASAR, native helper resources and runtime files were inspected. The final audit covers all 392 reachable Git blobs, all files in the [public inventory](../PUBLIC-FILES.json), 5,277 ASAR files, 331 additional resource files and runtime files outside resources. Recognizable provider keys, GitHub tokens, Google/Groq/AWS keys and PEM private-key markers were scanned in UTF-8 and UTF-16. Secret/config/database/certificate filenames were checked separately.

No actual credential, private profile/database or encrypted credential file was identified in the payload or public candidates. Four key-pattern locations were reviewed: three historical versions and the current `tests/unit/ai-service.test.ts`. They are deterministic synthetic unit fixtures with fake crypto and in-memory storage, never live credentials. The audit exempts only their reviewed Git blob hashes, normalizing working-file CRLF/LF differences; other content changes require review. No credential rotation or Git history rewrite was indicated by these findings.

[The audit script](../../scripts/stage13b-audit.mjs) reports locations without printing matches. These are pattern/name checks plus source review; arbitrary unknown secrets, unreachable Git objects and external backups cannot be ruled out by this scan. Owner-profile contents are deliberately outside scope.

## 5. Teams Voice Insertion Root Cause

[VoiceTarget](../../native/TypeEase.Agent/src/TypeEase.Agent/Voice/VoiceTarget.cs) accepts a standard `Edit` control, or `RichEditD2DPT` only for `notepad.exe`. Other control architectures return no supported target. Teams' hosted composer has no adapter for proving its exact editable control and original caret/selection. Hosted WebView ownership logic in [HostedContent](../../native/TypeEase.Agent/src/TypeEase.Agent/Apps/HostedContent.cs) helps selection identity; it does not supply that voice insertion capability.

[VoiceHold](../../native/TypeEase.Agent/src/TypeEase.Agent/Voice/VoiceHold.cs) can retain a session without an insertion target so transcription and Copy still work. Insert then fails closed. [The PTT controller](../../src/main/voice/ptt-controller.ts) displays “Cannot verify safe insertion. Use Copy.” when auto-insert is requested but verification fails. With auto-insert off, Copy is the expected result. Selected-app policy is another independent gate. The confirmed implementation boundary explains the reported symptom; no actual Teams session was newly diagnosed or tested.

## 6. Teams Compatibility Fix or Remaining Limitation

No Teams insertion adapter was added. The current architecture cannot prove a Teams composer/caret using the narrow Edit/Notepad snapshots, and no authorized disposable Teams draft was available to establish another safe adapter. Copy-only remains intentional. Enabling automatic insertion cannot add support for Teams, browser composers or other unsupported editors.

A future adapter would need window/process and hosted-renderer ownership, exact editable composer and caret/selection identity, fresh-session and changed-target rejection, Unicode/multiline insertion, clipboard ownership/restoration and Undo acceptance. It must insert at the caret without replacing the entire value or generating Enter/Send. This stage did not open private conversations, edit a draft or send a message.

## 7. Native Safety Verification

Source review confirmed focus/editability/password checks, HWND/PID and UIA identity checks, bounded text snapshots, UTF-16 caret/selection verification, current text/caret revalidation and post-insertion verification. Paste is addressed to the verified control with a bounded `SendMessageTimeout`; it does not paste blindly into the foreground or use a broad UIA SetValue fallback. Selected-app and stale-session gates remain in place. Clipboard ownership guards were not changed.

189 native automated tests passed. Thirteen clipboard-dependent cases were intentionally excluded to avoid the owner's clipboard; they are not reported as passing. No native source or writing Apply code changed. Existing deterministic writing/voice regressions passed. Physical Notepad insertion, writing Apply, clipboard restoration and Undo remain unverified in this run; automated adapter tests do not establish Teams compatibility.

## 8. Gitignore Changes

[.gitignore](../../.gitignore) now keeps documentation private by default and makes only reviewed public documents, diagrams, media and this report eligible. It explicitly includes the SDD Markdown/PDF/print HTML and exporters, public architecture/IPC/compatibility documents, guide, manifests, plans, 30 Mermaid/SVG pairs and the synthetic Stage 12 screenshot. Media exceptions name the 25 GIF/poster pairs.

Build/install output, node_modules, native bin/obj, coverage, logs, temporary profiles, secrets/settings/databases, signing keys and raw Codex session folders/exports remain ignored. Source, project files, SQL migration, icons, build resources, tests, workflows and package-lock remain eligible. `git check-ignore --no-index` verifies both sides; tracked files were inspected separately because ignore rules cannot untrack them. No force-add was used.

## 9. Public Repository File Inventory

[PUBLIC-FILES.json](../PUBLIC-FILES.json) lists exactly 443 current public-file candidates, including 127 files under docs. Paths are unique, sorted and relative to the repository. It includes existing tracked source and eligible untracked work from earlier stages. The inventory itself and this report are included.

This is a review inventory, not staging or publication. Global user ignore rules are disabled for its enumeration; repository exclusions still apply. Private raw evidence and historical reports remain local for later review. No final Stage 13C Evidence Pack was created.

## 10. README Structure

[README](../../README.md) covers the product/download status, preview, ten core writing actions, translation/transliteration, personalization, communication, voice, providers/models, app preferences, privacy, history/dashboard, installation, own-key setup, shortcuts, support limits, stack/architecture, technical links, development, current tests, limitations and the existing MIT license.

Major features have examples and identifiable sections. Actual GIFs use relative Markdown image links and descriptive alt text. Settings walkthroughs and mock popup previews are explicitly distinguished. Physical/live demonstrations are marked pending. No unsupported HTML video player or nonexistent release URL is used; public download stays pending Stage 13D.

## 11. User Guide Path

[docs/USER-GUIDE.md](../USER-GUIDE.md) explains installation, first launch, provider/key/model setup, writing and language actions, instructions/style/dictionary, Copy-only communication, manual voice/PTT, separate spoken/output languages, auto-insert, app restrictions, history/privacy, themes, tray and startup.

Troubleshooting explains retained settings, fresh-key requirements, connection errors, unsupported insertion, the exact Copy warning, unsigned installation and disabled production updates. A settings change is never presented as a way to enable unsupported insertion.

## 12. Completed Feature GIF Inventory

25 GIFs and 25 PNG posters were captured from actual extracted-installer Electron windows. Nine groups show real settings with synthetic preferences. Sixteen groups show deterministic presentation states in the actual popup, bypassing capture/controller/AI. Mock labels are in captions/alt text/manifest and popup notes. No mock clip establishes provider quality, safe Apply, Copy execution, target compatibility or microphone behavior.

| GIF | Scope | Frames | Duration | GIF bytes |
| --- | --- | --- | --- | --- |
| [ai-providers](../media/ai-providers.gif) | Real settings; synthetic preferences | 4 | 12 s | 982,197 |
| [selected-apps](../media/selected-apps.gif) | Real settings; synthetic preferences | 2 | 6 s | 446,431 |
| [per-app-modes](../media/per-app-modes.gif) | Real settings; synthetic preferences | 2 | 6 s | 438,828 |
| [personalization](../media/personalization.gif) | Real settings; synthetic preferences | 4 | 12 s | 865,525 |
| [voice-settings](../media/voice-settings.gif) | Real settings; synthetic preferences | 3 | 9 s | 648,344 |
| [privacy](../media/privacy.gif) | Real settings; synthetic preferences | 2 | 6 s | 451,420 |
| [history-dashboard](../media/history-dashboard.gif) | Real settings; synthetic preferences | 2 | 6 s | 406,031 |
| [themes](../media/themes.gif) | Real settings; synthetic preferences | 3 | 9 s | 618,691 |
| [installation-policy](../media/installation-policy.gif) | Real settings; synthetic preferences | 2 | 6 s | 439,860 |
| [improve-writing](../media/improve-writing.gif) | Mock popup states | 5 | 15 s | 215,661 |
| [fix-grammar](../media/fix-grammar.gif) | Mock popup states | 2 | 6 s | 86,601 |
| [professional](../media/professional.gif) | Mock popup states | 2 | 6 s | 88,327 |
| [friendly](../media/friendly.gif) | Mock popup states | 2 | 6 s | 86,241 |
| [simplify](../media/simplify.gif) | Mock popup states | 2 | 6 s | 86,135 |
| [shorten](../media/shorten.gif) | Mock popup states | 2 | 6 s | 84,754 |
| [rewrite](../media/rewrite.gif) | Mock popup states | 2 | 6 s | 87,721 |
| [expand](../media/expand.gif) | Mock popup states | 2 | 6 s | 87,993 |
| [change-tone](../media/change-tone.gif) | Mock popup states | 2 | 6 s | 87,672 |
| [more-variations](../media/more-variations.gif) | Mock popup states | 3 | 9 s | 129,096 |
| [custom-instructions](../media/custom-instructions.gif) | Mock popup states | 2 | 6 s | 87,325 |
| [smart-reply](../media/smart-reply.gif) | Mock popup states | 3 | 9 s | 104,475 |
| [summarize](../media/summarize.gif) | Mock popup states | 2 | 6 s | 68,791 |
| [explain](../media/explain.gif) | Mock popup states | 2 | 6 s | 69,471 |
| [translation](../media/translation.gif) | Mock popup states | 2 | 6 s | 85,216 |
| [transliteration](../media/transliteration.gif) | Mock popup states | 3 | 9 s | 101,582 |

The Improve preview opens the real language dropdown and shows Hindi/English states. Transliteration shows both Hindi script directions. Smart Reply shows Professional/Friendly results. Personalization combines style, instructions and dictionary settings. History/Dashboard are empty-state previews. See the [37-row coverage plan](../MEDIA-RECORDING-PLAN.md) for the remaining workflow steps.

## 13. Completed Video Inventory

None. No MP4/WebM file was produced or claimed. These short state walkthroughs contain no recorded audio or cursor motion. Video paths remain null and have an explicit reason. Hardware/live workflow recordings should be captured before producing their video renditions. There is no video playback result to report.

## 14. Pending Media Recordings

[MEDIA-RECORDING-PLAN.md](../MEDIA-RECORDING-PLAN.md) preserves all 37 original recording numbers and gives exact synthetic input, app/settings, action and expected visible result for each gap. Full selection-to-generation-to-Apply/Copy flows, mode/tone menus, provider/key/model tests, read-only capture and protected-term behavior remain pending even where a result preview exists.

Manual voice, physical shortcut hold/release, waveform, transcription and language quality need authorized microphone/provider participation. Pending runs include Hindi speech to Roman Hinglish, English speech to Hindi and Urdu output. Also pending: verified Edit/Notepad insertion with Unicode/multiline/Undo/clipboard checks, unsupported-editor fallback, populated history/search/filter/deletion, selected-app enforcement, capture policy, tray, sign-in, clean-VM installation/upgrade/uninstall and lifecycle retention. Teams stays Copy-only. Theme selection and disabled update status are already shown; no live update is available.

## 15. Media File Sizes and Optimization

GIFs total 6,854,388 bytes (6.54 MiB); posters total 1,570,962 bytes (1.50 MiB). Individual clips are 6-15 seconds, with three seconds per frame and an infinite loop. Settings are 1100 × 760; popup captures use a tighter 430 × 360 page rectangle. There are 62 frames across 25 clips. The largest GIF is the provider walkthrough at 982,197 bytes, below 1 MiB.

The GIF parser and Windows decoder verify frame counts/timing; decoded exported frames and full-size samples were inspected for text/script legibility and private content. Cropping is an actual Electron capture rectangle, not a redrawn interface. Settings content is scrolled into view. No fabricated image, empty GIF or video placeholder was made. No cursor or continuous workflow motion is claimed. Loading all README GIFs still transfers about 6.54 MiB; future video renditions can follow genuine motion recordings.

## 16. SDD Links and Documentation Updates

[SDD Markdown](../SDD.md), [PDF](../TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.pdf), [diagrams](../diagrams/), [architecture](../architecture.md), [IPC](../ipc-protocol.md) and [compatibility matrix](../compatibility-matrix.md) are linked from public documentation. Stage 13B notes record credential/profile isolation, Teams' boundary, evidence scope and the allow-list. Historical Stage 12 results remain labeled separately.

The SDD remains 23 chapters and its regenerated PDF has 27 pages. All pages were rendered and visually reviewed, including the final Stage 13B/source-map page. The 30 editable Mermaid and 30 SVG diagrams remain unchanged because implementation behavior did not change. References to private historical reports are plain local-record notes rather than broken public links.

## 17. Netlify Media Manifest

[media-manifest.json](../media-manifest.json) records feature, description, GIF path, null video path/reason, PNG poster, alt text, dimensions, frames, duration, measured GIF/poster bytes, caption, real/mock status and compatibility-evidence flag. Paths are relative to repository root. All referenced assets exist and match measured metadata. It is prepared for Stage 13D.2; no website was built or deployed.

## 18. Regression Test Results

These are newly run Stage 13B results, separate from historical stage claims:

| Check | Result / scope |
| --- | --- |
| `npm.cmd run typecheck` | Passed |
| `npm.cmd run lint` | Passed with zero warnings |
| `TYPEEASE_TEST_BUILD=1 npm.cmd test` | 49 files; 908 passed; 3 live-provider tests skipped |
| Native solution tests, clipboard cases excluded | 189 passed; 0 failed; 13 clipboard-dependent cases deliberately excluded |
| `npm.cmd run dist:verify` | Passed packaged ASAR/native/WASM/license/update-policy/resource checks |
| Installer payload SHA-256 comparison | 403/403 files matched |
| Isolated extracted-installer launch | Passed; 12 unconfigured providers; no existing private content; zero intercepted cloud/startup writes |
| Credential/history/name audit | Passed with only exact reviewed synthetic unit fixtures |
| Public links / ignore rules / manifest | Passed; see publication review |
| PDF/GIF exports | 27 PDF pages and 62 decoded GIF frames reviewed; timings/counts verified |

The native restore initially failed in the restricted sandbox; the authorized retry restored packages and passed. No live-provider, physical microphone/editor, owner clipboard or clean-VM claim is implied. This documentation/QA-only stage required no native publish, production rebuild or installer rebuild.

## 19. Updated Installer Information, if rebuilt

Not rebuilt. Existing owner-review artifact: `TypeEase-AI-Setup-1.0.0.exe`, version 1.0.0, Windows x64, 180,019,736 bytes (171.68 MiB). It remains unsigned; production automatic updates remain disabled. The installer stays ignored and has no invented public download URL.

SHA-256: `e672b4827cee1578322ff91ab2e22cf1a808d6ece14a6edaea57af5ae143fac4`.

This is the recomputed checksum of the unchanged artifact. A later rebuild must generate its own checksum. Extraction and isolated launch do not replace clean-VM lifecycle acceptance.

## 20. Privacy and Publication Review

Public documentation, media, diagrams and file candidates were reviewed. Only synthetic writing text/preferences appear in captures. No real keys, tokens, personal emails, chats, real history, Windows account name or private local path was included. Provider views show unconfigured status. Two startup-registration test paths were reviewed as synthetic Test Name fixtures, with no filesystem access. Private QA reports retain local paths only under ignored evidence; no raw report/profile was added to the public allow-list.

Relative links in public Markdown resolve to existing public candidates (or directories containing them). All 30 diagram pairs exist. GIFs decode with their expected frame counts/delays; posters and measured manifest metadata agree. Video playback is not applicable because no video exists. README/guide explain cloud data flow, unencrypted local history, history-on/Forever defaults and unsupported insertion accurately.

Private evidence and genuine prior stage records were preserved locally for a later Stage 13C review. No final evidence pack, commit, push, release, deployment or competition submission occurred.

## 21. Files Created or Modified

Stage 13B modified `.gitignore`, `AGENTS.md`, `README.md`, `docs/SDD.md`, the SDD print HTML/PDF, architecture/IPC/compatibility documents and the original media inventory. It created the user guide, recording plan, media manifest, exact public inventory, this stage report, 25 GIF/PNG pairs and four audit/capture/encoding scripts: `scripts/stage13b-audit.mjs`, `stage13b-packaged-qa.cjs`, `stage13b-media.ps1` and `stage13b-gif-timing.mjs`.

Ignored local evidence includes the before-status snapshot, test logs, payload comparison, credential audit, isolated-profile report, captured/decoded frames, PDF review renders and document-generation helpers. The pre-existing Stage 13A SDD exporters, diagrams and screenshot are now public candidates. Existing application/native/build/test changes belong to earlier stages and were preserved.

## 22. Git Status

The baseline contained 95 short-status entries with existing committed/uncommitted work. Every baseline path remains present in the final short-status set. The index is unchanged and contains no staged changes. Source/native/build/test modifications shown by Git predate this stage; no source change is attributed to this documentation work.

Public-file eligibility is recorded in the 443-path inventory. Raw evidence, old stage files, QA profiles, installer/build output and credentials remain ignored. Nothing was reset, stashed, cleaned, discarded, staged, committed or pushed. The worktree intentionally remains dirty for owner review.

## 23. Remaining Limitations

Teams and other unsupported voice editors remain Copy-only. Live provider/multilingual speech, complete writing/capture/Copy/Apply workflows, hardware/clipboard/Undo, OS tray/startup, accessibility, clean-VM lifecycle and long-run checks remain pending as applicable. The installer is unsigned and has no production update source. New settings clips and mock presentation previews cannot close those acceptance gaps.

Pattern scans cannot prove the absence of every possible secret. Public publication and final evidence review are later-stage work. The explicit allow-list controls eligibility, but does not remove already tracked content or publish anything.

## 24. Final Verdict

PASS WITH WARNINGS. Security and documentation checks completed within their stated scope. Specific compatibility and recording gaps remain documented with exact next steps. Stage 13B stops here for owner review. Stage 13C has not begun.
