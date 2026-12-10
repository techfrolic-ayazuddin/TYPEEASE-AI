# TypeEase AI · Stage 13B.15

Windows installer rebuild and development freeze · 10 December 2026

## 1. Executive Summary

TypeEase AI 1.0.0 was rebuilt from the current working tree for Windows x64. The installer payload matched the unpacked application file for file. The development app and unpacked production app started with isolated profiles, connected to the latest helper and quit cleanly. Owner installation, physical Voice Typing and signed distribution remain open.

## 2. Latest Source Baseline

The build used Git HEAD `0f83954986f282376122299825e40378ded2b3c3` plus the existing working-tree changes. The initial status is recorded in `docs/evidence/STAGE-13B.15/baseline-status.txt`. The 341-file SHA-256 source-input manifest is `release/source-inputs.json`. Its SHA-256 is `ad170d7f9df56278f6bf1b61c3b6fe0ee0d5ba116ae3c17880cd904e8fe02d75`. Application runtime source was preserved. The distribution verifier accepts an optional staging path and defaults to the original release directory.

## 3. Final Feature Verification

| Area | Current release evidence |
| --- | --- |
| Improve, Fix Grammar, writing modes and variants, Translation, Transliteration, Smart Reply, Summarize and Explain | Included in the production bundles and covered by application regression tests. No live provider sessions were started. |
| Custom Instructions, Personal Writing Style, Dictionary and provider/model setup | Present in the packaged settings. Isolated startup verified empty instructions and dictionary. Tests cover persistence and provider interactions with test transports. |
| Manual Voice Typing and Push-to-Talk | Included in the production bundles. Tests cover permission, generation and cancellation, first-hold retry, native target checks and manual/held flows. |
| Voice overlay and microphone-driven waveform | Packaged and development preload IPC reported the overlay idle with no armed session. Recorder and waveform logic have automated coverage. Physical startup time and waveform response remain open. |
| Preferred voice output language, verified insertion and Copy fallback | Packaged settings accepted English input and Hindi output. Tests cover language routing, editor and caret guards, clipboard ownership, and confirmed Copy dismissal. Physical conversion, insertion, clipboard restoration and Undo remain open. |
| Selected Apps, per-app rules, privacy and customization | Selected Apps and per-app writing mode controls were exercised in the isolated packaged UI. Native registration, shortcut rejection and persistence were verified. Production update, password, target and app restrictions remain in force. |

## 4. Custom Shortcut Verification

Settings → Shortcuts opens the clickable Capture selected text combination. It accepts a replacement or offers Cancel and Reset to default. The default is Ctrl+Alt+Space. Actual development and packaged Windows runs registered Ctrl+Alt+F10 immediately with automatic detection inactive. The packaged run rejected Ctrl+Space because it matches the default Push-to-Talk chord and preserved the prior setting. The new setting was written to disk in the packaged run and restored on a separate development launch.

Focused application and native tests cover unsupported input, conflicting Windows/other-app registration, Push-to-Talk overlap in both directions, cancellation, reset, previous-binding preservation and retry. Earlier local evidence exercised Save, Cancel and Reset with isolated renderer fixtures and used two native processes to contend for an actual Windows hotkey. That contention is separate from the packaged registration check.

## 5. Voice Typing Compatibility Status

| Editor | Last available owner result or limits |
| --- | --- |
| Notepad and Chrome | Owner reported Working. Exact capture, insertion, restoration and Undo stages were unavailable. |
| Edge | Owner did not test. A historical local fixture exposed writable controls. |
| Firefox | Owner reported Failed. Local probes alternated between a writable Group and a read-only Document. No trace identifies the failing hold. |
| Brave, Google Docs and Gmail | Owner reported Copy-only. Successful Copy and clipboard restoration were not recorded. |
| ChatGPT Desktop | Owner did not test. |
| ChatGPT in browser | Owner reported Failed. No controlled composer reproduction. |
| Microsoft Teams | Owner reported Copy-only. One fresh Stage 13B.7 unpacked hold failed before Listening. A later installed trace was associated with Teams by the owner, reached Preparing at 340 ms and cancelled natively at 371 ms. Its host identifier and cancellation cause were unavailable. Later holds produced transcripts and one offered Copy. Completion of Copy, insertion, restoration and Undo remain unverified. |
| Word | Owner reported Failed. The NativeOM path has automated coverage. Caret and insertion in a writable blank document require a physical check. |
| VS Code | Owner reported Failed. No attributable editor trace. |
| WhatsApp Desktop and Outlook | Owner did not test. |

The current release has zero cold and zero warm physical attempts. Shortcut activation, Preparing, Listening, recording, transcription, confirmed Copy, automatic insertion, clipboard restoration and Undo require distinct evidence. Automatic insertion remains opt-in and requires a supported, revalidated target. A verified writable target can use Copy when insertion is unavailable. Password, protected, read-only and unverified recording targets fail closed. No messages were sent. [Compatibility matrix](../compatibility-matrix.md).

## 6. Development Launch Verification

Two actual `npm.cmd run dev` runs used one isolated profile. Both verified the Vite renderer, preload, settings, idle voice overlay, helper 0.6.0 and clean exit with no helper left running. The first run registered a new Windows capture chord, disabled it after the check, exercised close-to-tray and window restore, and verified duplicate launch rejection. The restart recovered the saved chord and test settings. The owner profile and startup settings were untouched. Push-to-Talk remained disarmed.

## 7. Exact Automated Test Results

| Gate | Passed | Failed | Skipped | Excluded |
| --- | ---: | ---: | ---: | ---: |
| Vitest with the repository test-build environment, 57 files | 998 | 0 | 3 | 0 |
| Native Windows .NET suite | 335 | 0 | 0 | 13 |
| PowerShell diagnostics collector self-checks | 7 | 0 | 0 | 0 |

The three Vitest skips require live providers. The 13 excluded tests are the ClipboardVault and ReplacementClipboard desktop cases. Running them from the active owner's desktop could change its clipboard. Strict main and renderer TypeScript checks, ESLint with zero warnings, production build, native Release build and publish, and distribution resource verification passed. The NuGet advisory endpoint was unavailable. A session-local offline retry with cached dependencies and `NuGetAudit=false` proceeded without editing project configuration or assertions. Current NuGet advisories remain unverified.

## 8. Native Helper Build and Hash Verification

Helper 0.6.0 uses protocol 4 and a self-contained Windows x64 release with .NET Core and Windows Desktop 10.0.15. Fresh Electron connections showed matching helper paths and DLLs, and the helper exited on graceful quit.

| File | SHA-256 |
| --- | --- |
| `TypeEase.Agent.exe` | `f6e224d7d346f73f9485f870194484eb52081f08e4c5696007c72bf670137e81` |
| `TypeEase.Agent.dll` | `1ab4809b984090955d54a4f755536b7e2d84b7cd67f16495e9cc3d58284fed2f` |

Both hashes matched the native Release output, development resources, published native resources, unpacked app and extracted installer. See `docs/evidence/STAGE-13B.15/helper-comparison.json`.

## 9. Windows Installer Build Results

Electron Builder 26.18.0 and the existing NSIS configuration produced an assisted per-user installer with branding, a Start Menu entry, optional desktop shortcut and uninstall support. Configured uninstall preserves application data. The earlier installer, its unpacked build and checksum were retained under `release/stage13b15/previous/` during final promotion.

The first build could not reach the Electron download. The successful retry used the local cached Electron 45.6.1 archive for the pinned version, SHA-256 `e7677a96d51a3c6f4eb6b3d9fc68600f50720e31b9d9ce2f5afab1bbe091348d`. The packaged app includes the required runtime and runs without developer tools. Install, upgrade, uninstall and profile retention were inspected in configuration and remain open on a clean VM.

## 10. Installer Path, Version and Architecture

- Installer `release/TypeEase-AI-Setup-1.0.0.exe`
- Version 1.0.0, Windows x64, app ID `com.typeease.ai`
- Build timestamp 2026-12-10 12:42:27 IST (07:12:27 UTC)

## 11. Exact File Size and SHA-256

180,137,013 bytes (171.792 MiB). SHA-256 `d956cdb87263b7c85204733c3202a8d56cfeae42ed572c426767d44c2db72fe3`. Installer, helper and source metadata are recorded in `release/SHA256SUMS.txt`.

## 12. Installer Payload Verification

The actual NSIS installer was extracted. All 405 application payload files matched the verified unpacked build by relative path and SHA-256. The distribution verifier checked 5,744 ASAR entries and 222 native publish files. The packaged main and React outputs, four preloads, voice overlay, writing popup, application and tray icons, database migration, SQLite and WASM, and production dependencies and notices were present. Third-party notices cover 78 production packages plus the bundled .NET runtime. Per-file evidence is in `payload-files.json` and `payload-comparison.json` under the private Stage 13B.15 evidence directory.

## 13. Fresh-Profile Credential Isolation

All 12 writing providers and both transcription providers were unconfigured. History, dictionary and instructions were empty, voice and automatic insertion were off, and the fresh profile had no secrets file. The packaged test attempted zero provider fetches. The app used normal production provider mode even with test overrides supplied to the QA process.

The scan covered 483 current eligible files, 5,277 ASAR files, 331 other resource files and 72 runtime files. It found no forbidden entries and no packaged key-pattern findings. The sole source match was a reviewed synthetic unit fixture. The scope was current files and recognizable patterns, without scanning private owner data or Git history. No recordings, transcripts or QA profiles were found in the payload.

## 14. Packaged Application QA

The actual x64 unpacked production application passed startup, helper connection and hash, Dashboard, History, AI settings, Selected Apps, per-app mode, Shortcuts, Push-to-Talk settings, output language, idle overlay and native tray setup. Light, Dark and Follow Windows themes rendered. The changed shortcut persisted to disk and the app and helper exited cleanly. The harness used an isolated profile, blocked provider requests and startup-setting writes, and reached the application via the normal Electron bundle and preloads. Local desktop registration succeeded. The smoke test left microphone access disarmed and did not open or edit an external composer.

## 15. Signing and Update Status

Windows Authenticode reported `NotSigned`. Authorized signing credentials were unavailable. Windows may show a publisher or SmartScreen warning. Production automatic updates remain disabled, with no trusted update feed or signer configured. Signature verification remains enabled for a future configured updater. The build changed no Windows security settings.

## 16. Documentation Synchronization

README, User Guide, Markdown SDD and PDF, architecture, compatibility matrix, public inventory and media manifest were updated. AGENTS.md received no Stage 13B.15 edit. Existing GIFs, posters, videos and technical diagrams were preserved. The current media manifest contains 25 GIFs, 25 posters and two WebM clips. Asset paths and byte counts matched. These clips predate the shortcut editor.

## 17. README and SDD Link Verification

All five requested README targets resolved and are eligible for tracking. They are the Markdown SDD, PDF SDD, architecture diagrams, User Guide and compatibility matrix. The regenerated PDF contains 27 pages. Each page rendered and was inspected with the diagrams and content in place. The release is documented using its local path.

## 18. Gitignore and Public Inventory Review

The existing `.gitignore` rules were preserved. Probes confirmed that node_modules, generated builds, installer output, native bin and obj, project secret and database files, raw Codex sessions, logs, isolated profiles and unreviewed evidence stay excluded. The current inventory lists 483 eligible files, including 137 documentation files. It includes reviewed documentation, the SDD and diagrams, media, application source, tests and build scripts. Nothing was force-added.

## 19. Owner Acceptance Checklist

1. Exit existing TypeEase instances from the tray.
2. Install the Stage 13B.15 Windows candidate.
3. Launch TypeEase AI from the Start Menu.
4. Check app 1.0.0 and connected helper 0.6.0.
5. Check that existing settings survived the upgrade.
6. Try Improve and Fix Grammar on disposable text.
7. Try Translation and Transliteration.
8. Record and save a custom Capture selected text shortcut, then try a conflict.
9. Restart and verify the custom chord is still active.
10. With an eligible editor in focus, try the first Push-to-Talk hold after a fresh start.
11. Try Voice Typing in a disposable supported editor.
12. Check guarded insertion or the documented Copy fallback.
13. Confirm successful Copy dismisses the overlay. If testing insertion, check clipboard restoration and Undo separately.
14. Verify preferred voice output language on a disposable sample.
15. Check Selected Apps and the restrictions with an allowed and a disallowed app.
16. Exit through the tray and verify graceful shutdown.

Owner acceptance awaits results from this exact installer. Use blank or disposable editors and keep Teams and ChatGPT messages unsent.

## 20. Remaining Known Limitations

Physical first-hold reliability, microphone and provider timing, independent per-editor voice results, desktop clipboard and Undo, and a clean-VM installer lifecycle are open. Teams, Firefox, Word, browser ChatGPT and VS Code have incomplete or negative earlier evidence. No public signature or trusted update feed is configured. Fresh NuGet advisories were unavailable. Previously documented performance measurements retain their original scope. Long-run stability and full accessibility verification remain open.

## 21. Stage 13C Evidence Handoff

The private `docs/STAGE-13C-EVIDENCE-INVENTORY.md` indexes actual stage reports, available local sessions, attached prompts, architecture and engineering decisions, test progression, owner results, installer hashes, security checks and gaps. Historical model and reasoning-effort settings were unavailable for attribution. Raw sessions and private profiles stay local. Evidence Pack creation awaits owner review.

## 22. Git Status

The worktree retains the existing committed and uncommitted work. At final review, status listed 66 modified tracked paths and 67 untracked status entries, with directories collapsed in the status view. The index was empty of staged changes. There was no commit, push, publication or deployment.

## 23. Final Verdict

**PASS WITH WARNINGS.** The final Windows installer was rebuilt, extracted, matched to its payload and checked in isolated development and packaged runs. Physical Voice Typing, unsigned-install and clean-VM acceptance remain open. Application development is frozen except for release-blocking defects. Stage 13C awaits owner review.
