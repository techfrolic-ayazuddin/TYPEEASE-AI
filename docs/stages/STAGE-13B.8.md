# Stage 13B.8 · Windows release candidate and product acceptance

9 December 2026 · TypeEase AI 1.0.0 · Windows x64

## 1. Executive summary

The local installer is ready for owner testing. The owner tried the first intentional hold in an empty Teams self-chat composer after starting the latest Stage 13B.7 unpacked app. Listening did not appear. This is a failed acceptance case, even though the app launches and the automated tests pass.

## 2. Latest source baseline

The build includes the working tree based on `0f83954986f282376122299825e40378ded2b3c3`, including uncommitted Stage 13B.7 corrections. No application source changed in this acceptance stage. The local build-input inventory records paths and SHA-256 for 276 files. The inventory file itself hashes to `69d5d9925414173260ca0b80e623ae8dd7468ada988b622bb03710ac84f1d787`. The extracted payload has a separate file-by-file hash inventory. A checkout of the commit alone would omit those working-tree changes.

## 3. First-attempt Push-to-Talk results

| Physical observation | Result |
| --- | --- |
| First intentional Teams hold after fresh startup, latest Stage 13B.7 unpacked app | 1 attempted, 0 reached Listening |
| Remaining nine controlled holds, including warm holds | No observations supplied |
| Cold microphone, early release, protected field, unverifiable target and cancellation | Automated coverage. Current physical results pending. |

The earlier screenshot showed a password-field message before Listening. It predates the helper correction that distinguishes an explicit password flag from an unavailable flag. No same-attempt evidence identifies which check stopped the latest hold. Startup shortcut registration, target validation and microphone initialization are distinct steps. The existing opt-in hold trace records these boundaries. Release during preparation and late callbacks are covered in the controller and recorder tests. The app still requires verified eligibility before it can start capture.

## 4. Teams development results

The owner reported earlier development success. The transcript fixture setting during that run is unknown. This stage verified fixture-free development startup, restart, the running helper, singleton behavior and graceful exit using an isolated profile. Those checks disabled voice. Earlier metadata observed a focused writable Chrome Edit, collapsed selection inside the document and bounded descendant ownership. Other samples reached a read-only Document or an unfocused Pane. None identifies the target of the latest failed hold.

## 5. Teams production results

The owner confirmed the Stage 13B.7 unpacked executable path. Activation failed before visible Listening. Microphone capture, transcription, preferred output language, insertion, clipboard restoration, Undo and Copy were unobserved on that hold. An explicit Copy fallback requires a transcript and a safely recording-eligible target. Fresh Stage 13B.8 packaged startup connected the matching helper and loaded the idle overlay. No Teams message was sent.

## 6. Teams actual installed results

An owner-reported installed failure exists historically. The supplied executable path was inside `release/stage13b7/win-unpacked`. No distinct installed executable, corresponding running helper or controlled installed result has been verified. The final installer is available for this comparison.

## 7. Word compatibility results

The owner’s Word sample exposed a Win32 Pane without writable UIA text patterns. A later sample captured Windows Terminal. Word’s focused NativeOM adapter checks document identity, writable/editable state, protected mode, selection and foreground with a bounded timeout. Native regression coverage passed. First-hold eligibility, actual Unicode and multiline insertion, protection rejection, clipboard restoration and Undo in a blank unsaved Word document remain pending.

## 8. Notepad and other editor results

Notepad has historical owner-reported success. The current native suite covers standard Edit and supported Notepad targets. The local browser fixture provides separate textarea and contenteditable controls. Current physical verification is outstanding for all three. Unknown or changed targets retain the existing rejection or Copy path. [Compatibility matrix](../compatibility-matrix.md) · [Local browser fixture](../fixtures/voice-editors.html)

## 9. Feature regression results

| Area | Evidence in this stage | Open verification |
| --- | --- | --- |
| Improve, Grammar, Professional, Friendly, Simplify, Shorten, Rewrite, Expand | Automated suite and actual development popup controller with a mock writing provider | Live response quality and physical Apply |
| Tone, variations, instructions, translate, transliterate, Smart Reply, Summarize, Explain | Automated suite and labeled existing result previews | Live requests and output quality |
| English, Hindi, Roman Hinglish, output language, script validation | Language fixtures, script checks and a mock English-to-Hindi switch | Real speech and multilingual quality |
| Writing style, dictionary, protected vocabulary | Settings capture and automated behavior checks | Owner preferences after upgrade |
| Manual voice, PTT, waveform, spoken language, original transcript, writing modes | Controller, recorder, native eligibility and overlay tests. Real idle packaged overlay loaded. | First hold reproduced a failure. Live speech, waveform, insertion and physical clipboard remain open. |
| Copy fallback, dismissal | Tests cover native acknowledgement, 500 ms dismissal and stale-session/timer handling | Physical clipboard and Undo |
| Providers, models, selected apps, per-app modes | Isolated packaged settings, historical packaged picker captures and automated checks | Live provider/model discovery |
| History, Dashboard, themes, tray, startup | Fresh empty screens, theme changes, isolated development hide/restore, singleton and zero startup writes | Real Windows sign-in and retained owner data |

## 10. Completed real GIFs

The collection has 25 GIFs and 25 PNG posters. Eight writing GIFs now capture the development popup opening on a supplied synthetic selection, running its controller and displaying an offline mock response. Improve also switches output language. Five packaged settings captures were refreshed for provider switching, personal style/dictionary, voice settings, History/Dashboard and themes. Four earlier settings GIFs remain, including the searchable app picker. The captures show application windows only. [Media manifest](../media-manifest.json)

## 11. Completed videos

Two silent VP8 WebM walkthroughs use timed frames captured from TypeEase. Both were decoded and played in Chromium. They show the Improve mock response and language change, and switching unconfigured providers in the packaged settings. The source frames are held for three seconds each. [Improve](../media/improve-writing.webm) · [Provider settings](../media/ai-providers.webm)

## 12. Remaining mocked or pending demonstrations

Eight other popup GIFs retain illustrative result states for tone, variations, instructions, Smart Reply, Summarize, Explain, translation and transliteration. No clip demonstrates a paid provider call. Physical PTT, microphone waveform, speech-to-Hinglish, verified insertion, clipboard restoration and Copy dismissal still need a controlled recording. The recording plan gives sample text and capture steps. [Recording plan](../MEDIA-RECORDING-PLAN.md)

## 13. Exact automated test results

| Verification | Result |
| --- | --- |
| Vitest | 53 test files passed. 960 cases passed, 0 failed, 3 live-provider cases skipped. |
| Native .NET | 316 passed, 0 failed, 0 skipped in the selected suite. 13 physical clipboard cases excluded. |
| Strict TypeScript, ESLint, production Electron build | Passed. Zero lint warnings. |
| Self-contained win-x64 Release build and publish | Passed. Cached dependencies used. |
| Distribution resources | 5,744 ASAR entries. All 222 published native files verified. |
| Performance fixture | A single 10,000-entry run took 3,107.2 ms to seed and 30.1 ms to list. This measures the fixture on this machine. |

## 14. Native helper verification

Helper 0.6.0 uses protocol 4. The executable SHA-256 is `f6e224d7d346f73f9485f870194484eb52081f08e4c5696007c72bf670137e81`. The managed DLL SHA-256 is `1d987c3fdff0125ac2aea310c1195a3d5ecd810b7f24fe2f24ef9597854f51d7`. Both match in development resources, Release output, the self-contained publish, the Stage 13B.7 unpacked app, final unpacked resources and the extracted installer. Development and final packaged QA also checked the actual running helper path and DLL. Installed helper comparison is pending.

## 15. Final installer build results

Electron Builder 26.18.0 packaged Electron 45.6.1 with NSIS. A preliminary staging build included development runtime files and was rejected. The final build used the standard Electron distribution. All 403 application files extracted from the actual setup executable match final staging by relative path and SHA-256. Checks covered current renderer/main/preload bundles, SQL migrations, SQLite/WASM, icons, runtime DLLs, dependency notices and PE architecture. Installer configuration selects per-user installation, offers a desktop shortcut, creates a Start menu entry and retains app data on uninstall. Clean-VM execution of these installer options remains pending.

## 16. Installer path, version and architecture

Local handoff is `release/TypeEase-AI-Setup-1.0.0.exe`, version 1.0.0, Windows x64. Its matching unpacked application is `release/stage13b8-final/win-unpacked/TypeEase AI.exe`. The previous installer is retained under the ignored `release/stage13b8-previous/` directory.

## 17. Installer size and SHA-256

180,043,279 bytes. SHA-256 `ac9caca7024adee96e3c53412bccffed35e144ca00591c93b8446ea75ba3a268`. The root installer and checksum file match verified staging. The checksum file is `release/SHA256SUMS.txt`.

## 18. Signing status

Authenticode returned `NotSigned`. Windows may display an unknown-publisher or SmartScreen warning. Production automatic updates are disabled.

## 19. Fresh-profile credential isolation

The final packaged app used a new temporary profile seeded only with QA safety preferences. Twelve writing providers and both voice providers were unconfigured. History, dictionary and custom instructions were empty. No secrets file was present. The idle voice overlay loaded, the packaged build ignored development provider overrides, and the harness observed zero app network calls and zero startup writes. The package contained no owner database or saved audio. A pattern audit examined Git history, candidate files, 5,277 ASAR files, 331 additional resources and 71 runtime files. The only credential-pattern matches were reviewed synthetic unit-test fixtures. Pattern scanning cannot identify arbitrary secrets. Existing owner data was left in place.

## 20. Actual installation acceptance

The final per-user setup has been handed to the owner. Installed process identity, launch, first hold, writing, Copy and upgrade retention still need evidence. The isolated packaged run established first-launch defaults and helper shutdown. A fresh profile does not test upgrade retention.

## 21. README, SDD and user guide verification

The README, guide, architecture notes and compatibility matrix describe the failed first hold and distinguish mock-provider walkthroughs from illustrative previews. The SDD was regenerated and all 27 pages rendered. The diagram inventory contains 30 Mermaid sources with matching SVG exports. [README](../../README.md) · [User guide](../USER-GUIDE.md) · [SDD source](../SDD.md) · [SDD PDF](../TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.pdf) · [Architecture diagrams](../diagrams/README.md)

## 22. Gitignore and public inventory verification

The allowlist covers this report, the reviewed GIFs/posters and the two WebM files. Installer files, raw evidence, local profiles, credentials, sessions and the private handoff remain excluded. The public inventory lists 471 tracked or eligible untracked files, including 137 under `docs/`. [Public-file inventory](../PUBLIC-FILES.json)

## 23. Remaining known limitations

The first intentional Teams hold failed. Its exact failing step is unknown. Real Word NativeOM behavior, per-control Chrome insertion, microphone capture, real clipboard restoration/Undo, installed upgrade retention, clean-VM lifecycle and long-duration stability remain open. Full mixed-DPI, accessibility and live multilingual quality acceptance also remain open.

## 24. Stage 13C evidence handoff

The private handoff index points to the source and payload hash inventories, build and QA results, owner observations, historical stages and available prompt records. It distinguishes recorded facts from unknown model settings. The evidence pack remains a separate stage.

## 25. Owner acceptance checklist

1. Exit each running TypeEase instance through its tray menu. Compare the setup file with the SHA-256 above. Install for the current user and launch from the Start menu. Verify the running TypeEase executable points to the installation directory and the running TypeEase.Agent executable to its sibling `resources/native`. Compare the two helper hashes in section 14. Check existing settings without displaying keys.
2. Focus the empty authorized Teams self-chat composer. Make one intentional hold. Record whether Listening appeared, whether an error appeared and its exact wording. Release or cancel without speaking. Leave the composer unsent. If it fails, preserve this observation before making any further attempts.
3. For an ambiguous failure, exit the app normally, set `$env:TYPEEASE_VOICE_DIAGNOSTICS='1'` in PowerShell and launch the verified installed executable from that shell. Repeat once. Share only the `Voice hold diagnostic` step, phase, code and elapsed time. Clear the opt-in variable after exiting. No transcript or full logs are needed.
4. Complete the ten-attempt series with build, editor, cold/warm state, hold number, release timing, Listening, error and cleanup recorded separately. Include early release, a disposable local password field, an unverifiable control and cancellation. Do not type a password. Avoid combining results from different builds into a success rate.
5. Once activation is understood, use a blank Word document, blank Notepad document and both local browser fixture controls. Verify safe insertion, Unicode, multiline, clipboard restoration, Undo and Copy dismissal using synthetic material and a disposable clipboard. Check read-only/protected Word documents separately. Real transcription and writing-provider requests require owner authorization before incurring charges. Keep personal drafts and Teams history off-camera.

## 26. Git status

The pre-existing dirty worktree was preserved. Changes during this stage are release documentation, the media manifest, selected media, the public inventory and scoped ignore exceptions. Generated builds, checksums and QA evidence are local. Nothing was staged, committed, pushed, published or deployed.

## 27. Final verdict

**FAIL.** The installer is verified for local owner testing. The required first-hold behavior failed in the owner’s controlled unpacked Teams test, and actual installed acceptance is open.
