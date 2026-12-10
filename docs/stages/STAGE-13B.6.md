# Stage 13B.6 — Final local Windows installer verification

Date: 9 December 2026. This report covers the current dirty source tree, not a new commit. Raw logs, isolated profiles, QA scripts and screenshots remain in ignored `docs/evidence/STAGE-13B.6/`. No public release or Stage 13C Evidence Pack was created.

## 1. Executive Summary

The local Windows x64 installer was rebuilt from the latest application source and freshly published self-contained helper. Build, strict typechecks, zero-warning lint, automated tests, payload verification, fresh-profile credential isolation and isolated development/packaged QA passed. The previous local artifact was replaced only after candidate verification and remains in `release/stage13b6-previous/`.

Teams and Word adapters are present, but physical insertion remains unverified. The installer is unsigned; production updates remain disabled. Clean-VM installation, upgrade, startup and uninstall require manual acceptance. Final verdict: **PASS WITH WARNINGS**.

## 2. Starting Repository Baseline

Branch `main`; HEAD `0f83954986f282376122299825e40378ded2b3c3`. Application 1.0.0, helper 0.6.0, protocol 4, settings schema 5. Starting status: 112 entries, comprising 54 modified tracked paths and 58 untracked entries. The index was unchanged. All existing work was preserved; no reset, stash, clean, staging or commit was performed.

Reviewed project instructions, README, package/lockfile, ignore rules, packaging, SDD, guide, architecture, compatibility matrix, historical Stage 11/12 and available Stage 13B through 13B.4 records. No Stage 13B.5 report was available; no additional completed Word fix was inferred. The old installer was 180,021,817 bytes; its checksum is historical and does not identify this build.

## 3. Latest Bug-Fix Verification

This stage changes release documentation and the PDF exporter, without adding application features or changing native insertion eligibility. Existing corrections were reviewed against source, tests and current QA:

| Correction | Evidence and boundary |
| --- | --- |
| Development startup / Electron recovery | `scripts/dev.mjs` and runtime tests; actual `npm.cmd run dev` fresh/restart loaded Electron 45.6.1 and the default current helper. |
| Provider dropdown placement | Shared viewport-bounded menu; current packaged geometry/focus assertions passed at 125% and 200%. |
| Selected Apps searchable picker / Add validation | Current packaged search, candidate selection, executable normalization, Add, filtering and clear/cancel assertions passed. |
| Voice error readability | Existing wrapping, expanded terminal-state bounds and scrolling remain; automated overlay coverage passed. No new physical monitor claim. |
| Copy dismissal | Existing code waits for confirmed native Copy success, shows Copied and dismisses after 500 ms; failure/stale/duplicate guards remain. Earlier real-overlay QA used a mocked clipboard. Current physical Copy acceptance is pending. |
| Push-to-Talk | Hold threshold, release/invalidation and third-key veto tests passed. Earlier owner reports are historical; no microphone or physical shortcut check was run here. |
| Preferred output language | Recognition hint and final output remain separate; preserve bypass, conversion, retry and script guards are tested. Live Hindi/Hinglish/English/Urdu quality is pending. |
| Notepad insertion | Narrow native Edit/Notepad adapters and paragraph/UTF-16 validation remain; current physical insertion/Undo is pending. |
| Teams hosted editor | Latest bounded range-owner containment correction is included; actual insertion has no subsequent acceptance result. |
| Word NativeOM / timeout | Focused `_WwG` adapter, ownership/writability checks and bounded STA deadline remain. One outstanding hung worker is retained until return or restart. No later completed COM correction was found. |

## 4. Teams and Word Actual Compatibility Status

The latest useful owner Teams diagnostic reached a writable focused Chrome Edit, with one collapsed selection, verified hosted/native ownership, selection within the document, a document owner descending from the editor and a same-element selection owner. The legacy exact-equality `editorOwnsDocumentRange=false` check blocked it. The current adapter verifies at most four safe same-process parents before reading text and rechecks afterward; protected, ancestor, unrelated and cyclic ranges still fail. This source correction has no subsequent physical insertion acceptance. Earlier read-only Document, unfocused Pane and Terminal samples do not prove composer eligibility.

The owner Word sample exposed a Win32 Pane without text/value patterns or writable evidence. Word recording/insertion therefore remains unresolved. Later Terminal samples are not Word evidence. The NativeOM implementation and synthetic tests do not establish live compatibility.

Recording requires verified writability. Missing or conflicting evidence blocks recording. If recording was safely allowed but insertion cannot be verified, the transcript remains available for explicit Copy. No safety check was relaxed, and no message was sent or draft altered.

## 5. Development Environment Verification

After the owner exited TypeEase through its tray menu, `npm.cmd run native:build` refreshed `resources/native`. Actual `npm.cmd run dev` fresh and restart checks passed using an isolated temporary profile: 16 assertions per run, renderer/preload loaded, helper connected at 0.6.0, synthetic settings persisted, close-to-tray/reopen worked, a second instance exited without duplication, and graceful exit stopped the helper.

The running development DLL matched its current Release output: SHA-256 `58719da67babcdfffe4c07c03a1d4270b0925c40d07bbc4afd56fdb05af9d3ed`. Development and distribution use separate publish options/outputs; distribution hashes are listed below. No owner settings or credentials were opened. Detection, voice and global shortcut registration were deliberately disabled in these isolated runs. Thus native connection and voice-settings initialization were verified, while physical shortcut registration and microphone readiness remain pending. Network and startup-write counters were zero; no renderer/preload crashes occurred.

## 6. Development Fixture Exclusion

Production guards reject the transcript fixture and development writing-provider, base-URL/model and mock overrides. Unit coverage passed. The actual packaged fresh-profile process was launched with development override variables present and still reported normal provider mode, 12 unconfigured real provider entries and zero provider requests. No audio or mock transcript was supplied.

The production allow-list excludes project tests, diagnostic launch scripts, temporary profiles, demo data and development server tooling. Diagnostic support in the helper is an explicit command path, not normal application behavior. QA debugger instrumentation ran only in isolated test processes; no application QA endpoint was added or packaged.

## 7. Complete Automated Test Results

| Gate | Actual result |
| --- | --- |
| `npm.cmd run build` | PASS, including both strict TypeScript projects and production Electron/Vite bundles. |
| `npm.cmd run lint` | PASS, zero warnings. |
| `$env:TYPEEASE_TEST_BUILD='1'; npm.cmd test -- --reporter=dot` | 53 files passed; **954 cases passed, 0 failed, 3 skipped, 957 total**. |
| Native command below | **308 passed, 0 failed, 0 skipped; 13 desktop clipboard cases excluded**. |
| `npm.cmd run native:dist` | PASS, fresh Release self-contained publish. |
| `npm.cmd run native:build` | PASS, current default development helper. |
| `npm.cmd run licenses` | PASS, 78 production packages plus .NET runtime notices. |
| `npm.cmd run dist:verify` | PASS against the final root release artifact. |

Native command was run directly in PowerShell so the filter reached .NET unchanged:

```powershell
dotnet test native/TypeEase.Agent/TypeEase.Agent.sln --no-restore --nologo --filter 'FullyQualifiedName!~ClipboardVaultTests&FullyQualifiedName!~ReplacementClipboardTests' -v q
```

Total passing automated cases: **1,262**. The three Vitest skips require live providers. The 13 excluded native tests access the desktop clipboard and were excluded under the existing owner-data restriction; they are not passes. No assertions were weakened. These counts do not establish physical microphone, clipboard or external-editor behavior.

Restricted native publish attempts first failed NuGet network/signature retrieval; normal-network retries passed. Restricted Electron/Edge launches encountered process/GPU access failures; approved normal execution passed with normal security settings. Older QA selectors were updated to the current picker, then those QA runs passed. These were environment/harness corrections, not hidden application-test exclusions.

## 8. Native Helper Build Results

Fresh .NET 10 Release `win-x64`, self-contained, multi-file, untrimmed publish succeeded. Distribution omits debug symbols and includes required COM/UIA/native dependencies and runtime. Helper version is 0.6.0, protocol 4. Current packaged processes connected successfully and exited cleanly.

| Published distribution file | SHA-256 |
| --- | --- |
| `TypeEase.Agent.exe` | `f6e224d7d346f73f9485f870194484eb52081f08e4c5696007c72bf670137e81` |
| `TypeEase.Agent.dll` | `17ce4ee8a5285ab1f555b27c01f7865c7bb5aa491989f7a6c7d5cd7093ba45a9` |

All 222 published native files match the production package. The different development DLL hash reflects the separate development publish options; the installer uses `release/native-win-x64`, not `resources/native`.

## 9. Windows Installer Build Results

The existing guarded Electron Builder 26.18.0 / NSIS pipeline built Electron 45.6.1 for Windows x64 with publishing disabled. Only its staging output directory was overridden for candidate review. Application version 1.0.0, application ID `com.typeease.ai`, icon and branding were preserved.

Configuration remains assisted per-user installation, no elevation, optional desktop shortcut, Start Menu shortcut, uninstall support and preserved user data on uninstall. Run-after-finish is disabled. The helper includes its runtime, so developer tools or a separate .NET install are not required by the package. Installer lifecycle execution itself remains pending.

Candidate and final distribution checks passed before/after copying the verified artifact into the expected release location. Build completed **9 December 2026, 09:21:48 IST / 03:51:48 UTC**, recorded from the generated file timestamp. Previous artifacts and evidence were retained; nothing was published.

## 10. Installer Filename and Local Path

Filename: `TypeEase-AI-Setup-1.0.0.exe`. Repository-local path: `release/TypeEase-AI-Setup-1.0.0.exe`. The owner reply provides the clickable full local path; this public report omits the workstation's personal directory name. Obtain the exact absolute path locally with:

```powershell
Resolve-Path -LiteralPath release/TypeEase-AI-Setup-1.0.0.exe
```

## 11. Installer Version and Architecture

Application **1.0.0**, Windows **x64**, per-user NSIS. Helper **0.6.0**, JSON-RPC protocol **4**, self-contained **.NET 10 win-x64**. Settings schema remains **5**.

## 12. Exact Installer File Size

**180,042,093 bytes**, **171.7015199661255 MiB**, rounded **171.70152 MiB**. This is the new installer size, not the extracted application size.

## 13. SHA-256 Checksum

```text
1a0d043430374f091cca86230d7f47bdf23899033621754b46dc748aa5a754b4  TypeEase-AI-Setup-1.0.0.exe
```

`release/SHA256SUMS.txt` was regenerated by final distribution verification and identifies this exact file.

## 14. Signing Status

Actual Authenticode result: **NotSigned**. No authorized signing credentials were supplied; the builder explicitly skipped signing. Windows may show an unknown-publisher or SmartScreen warning. No Windows security, signature verification or antivirus setting was disabled. Production update checks/install remain disabled with no approved repository/publisher; `verifyUpdateCodeSignature: true` remains configured.

## 15. Packaged Resource Verification

The verifier inspected 5,744 ASAR entries and all 222 native files. Required production content passed: main bundle, four preload bundles, main/popup/selection-button/voice renderers, migration SQL, sql.js JavaScript, external WASM, icons, native helper/runtime, update policy, production dependencies and third-party notices.

The actual NSIS executable was extracted without installation. **All 403 extracted application files, totalling 569,908,123 bytes, matched the staged production app by relative path and SHA-256; zero mismatches and zero extra extracted application files.** The final root verifier again matched production bundles to `out`, native resources to the fresh publish and notices/policy to source. Source maps, development scripts/profiles and private user-data paths were not bundled.

## 16. Fresh-Profile Credential Isolation Results

Actual packaged launch with an isolated fresh profile passed: all **12 registered writing providers unconfigured**, OpenAI/Groq transcription unconfigured, no secrets file, empty History, dictionary and custom instructions, writing style off, voice/auto-insert off. No previous recordings/transcripts or owner profile were imported. New users must configure their own providers. Zero provider network calls and zero startup writes were observed by the controlled harness.

The release audit covered 392 unique Git-history blobs, the final 467 intended public files, 5,277 ASAR files, 331 unpacked resource files and 71 runtime files. No forbidden private-data entries or actual credentials were found. Four recognizable-key matches were reviewed synthetic unit fixtures: three historical blobs and one current test file. No credential values were printed. Pattern/name scanning cannot prove the absence of every arbitrary secret; it supplements the resource allow-list and real fresh-profile check.

Existing credentials seen after reinstall on the same computer can come from preserved user data; that is separate from a fresh installation profile. The owner's existing profile was neither read nor modified. Real upgrade preservation remains pending.

## 17. Packaged Application QA

The actual candidate production executable passed fresh-profile screens at 100%, UI assertions at forced 125% and 200%, and a 125% hidden restart. Controlled fixtures affected only isolated profiles, startup/network instrumentation and synthetic popup/history content.

Verified navigation, first-run provider setup state, searchable Selected Apps picker, Add validation, empty restriction deny-all behavior, preferred-output settings, shortcut settings, dark/light/Follow Windows themes, Dashboard/History, settings persistence, close-to-tray/reopen and graceful helper exit. Dropdown geometry stayed inside the viewport, keyboard focus navigation passed, and the 900 x 600 minimum window was checked. The tested selected-menu label's contrast was at least 15.97:1; this is not a full accessibility audit.

Restart preserved synthetic settings and a synthetic History marker seeded only into the closed isolated database. Fresh privacy checks ran before that seed. Development override variables were ignored by the packaged process. Current screenshot samples were visually inspected; no blocking layout defect was found. No surviving test helper remained after graceful exits; network/startup-write counters stayed zero and errors arrays were empty.

Voice/detection were disabled. Synthetic popup IPC/DOM painting does not prove capture-to-popup latency, microphone readiness, shortcut registration or physical editor support. Live provider quality, Copy/clipboard/Undo, mixed-monitor DPI, full Narrator review and eight-hour stability remain pending.

## 18. Installation and Upgrade Verification

No authorized disposable Windows VM was available. Fresh install, launch from the installed location, existing-version upgrade, real settings/credential/History preservation, OS startup and uninstall are **pending**. The owner's installed application was not replaced, uninstalled or used as a QA profile. Packaged isolated restart is not an upgrade test. Installer configuration and payload checks passed within that boundary.

## 19. Documentation Updates

Updated README, [SDD](../SDD.md), [SDD PDF](../TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.pdf), print HTML, [user guide](../USER-GUIDE.md), [architecture](../architecture.md), [compatibility matrix](../compatibility-matrix.md), agent stage status, this report and [public-file inventory](../PUBLIC-FILES.json). The PDF exporter now uses Edge's normal sandbox. All PDF pages were rendered and inspected. Existing 30 Mermaid/SVG diagram pairs and 25 GIF/poster pairs were preserved.

Current artifact size/checksum and fresh test counts are distinguished from historical checkpoint results. Historical npm-audit figures were not presented as a new dependency audit. No screenshots or raw QA logs were promoted to public documentation without review.

## 20. README and SDD Link Verification

Relative-link verification covers intended public Markdown, including README links to the PDF, SDD Markdown, diagram index, user guide and compatibility matrix. All resolved targets exist and belong to the approved public set. The print exporter renders local document references as text to avoid leaking absolute file URLs into the PDF. Public inventory is the exact sorted set of current tracked/non-ignored untracked files, with global user ignores disabled for the check.

## 21. Gitignore Verification

Preserved existing reviewed rules and added only the exact public allow-list entry for this report. Verification covers 55 public/private path cases. Release binaries, dependencies, native build output, private settings/credentials/databases, raw evidence, crash/session exports and unreviewed historical documents stay ignored. Approved public docs, source, migrations, media and this report remain visible. Inventory: **467 files**, including **133 documentation files**. No files were staged or authorized for publication.

## 22. Stage 13C Evidence Handoff

Ready inputs are this report, current source, the updated SDD/PDF, existing Stage 13B corrective records, current build/test/resource/privacy results, ignored genuine packaged/development screenshots, existing reviewed media and the exact installer identity. Preserve the distinction between historical owner observations, current real packaged UI, controlled fixtures and unverified physical compatibility.

The agent is identified by its session instructions as GPT-6-based Codex. An exact served model identifier and reasoning-effort value are not exposed in the available evidence; no values are invented. Stage 13C has **not** started, and no final Evidence Pack was created. Raw logs/profiles remain private.

## 23. Owner Acceptance Checklist

All items below are pending owner execution on the new installer; none is marked passed by this stage.

1. Exit the previous TypeEase AI instance through the tray menu.
2. Install the new local installer after checking its SHA-256.
3. Launch the installed application.
4. If upgrading, verify your existing settings are preserved; also check your configured providers and History.
5. Test Improve and Fix Grammar on disposable text.
6. Test Translation and Transliteration.
7. Test Smart Reply and Summarize.
8. Test Custom Instructions.
9. Test Push-to-Talk in disposable Notepad text.
10. Test an empty Teams self-chat composer without sending any message. Record any safe Copy fallback or rejection accurately.
11. Test Word in a disposable blank unsaved document. Record whether recording and insertion are allowed.
12. Test preferred Hindi, Hinglish, English and Urdu output.
13. Verify successful Copy closes the voice overlay automatically; preserve unrelated clipboard content where needed.
14. Verify Selected Apps search, selection and Add behavior.
15. Verify History, Dashboard and all themes.
16. Exit gracefully through the tray menu and verify no helper remains.

Separately use an authorized disposable Windows environment for install/upgrade/startup/uninstall and preservation checks. Do not remove your real application data to simulate a new user.

## 24. Remaining Limitations

Teams and Word physical insertion/recording acceptance is unresolved. Physical Notepad/Unicode/RTL insertion, clipboard restoration, Undo, microphone/shortcut behavior and paid-provider multilingual quality were not retested. Installer is unsigned; updates are disabled. Clean-VM lifecycle, mixed-monitor accessibility and long-run stability remain pending. Pattern scanning is bounded by recognizable formats. Existing documented native pipe allocation and safeStorage deprecation concerns remain; no unrelated security rewrite was attempted.

## 25. Git Status

Branch and HEAD remain unchanged. All 112 starting status paths remain; the index is unchanged. Final top-level status still has 54 modified tracked paths and 58 untracked entries, since the new report is inside the already untracked `docs/` directory. Package-lock SHA-256 remains `dbee50bd6502574e981e2499dae4d65f874d50bac50c3cf5b4bfe3d3d380b28e`. No existing work was discarded, and no commit, push, tag, publication or deployment occurred. Generated release/evidence files remain ignored.

## 26. Final Verdict

**PASS WITH WARNINGS — Installer successfully rebuilt, with clearly documented compatibility, signing and manual acceptance limitations.**

The verified local artifact is ready for owner review. Stop here; proceeding to Stage 13C requires a new owner instruction.
