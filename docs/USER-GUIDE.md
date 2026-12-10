# TypeEase AI user guide

## Capture shortcut and release checks

Open **Settings > Shortcuts** and click the key combination beside **Capture selected text**. Press the new combination, then choose **Save**. Choose **Cancel** to keep your current shortcut. **Reset to Default** selects `Ctrl+Alt+Space`, which you can then save. A successful change takes effect immediately and survives an app restart. If Windows rejects the combination, TypeEase keeps the previous shortcut. TypeEase also rejects unsupported combinations and overlap with Push-to-Talk. An app's local shortcuts may only apply while it is focused.

Push-to-Talk requires a verified writable target before Listening starts. When recording is allowed and automatic insertion cannot be verified, the transcript can be copied for manual use. The overlay closes after Copy succeeds. See the editor-by-editor evidence before relying on automatic insertion. [Compatibility matrix](compatibility-matrix.md).

## Stage 13B.4 Teams and Word acceptance

Development builds now contain guarded UIA/hosted-editor and Word NativeOM voice adapters. Teams and Word are not yet verified as fixed. The latest Teams report identified a descendant range owner; the updated adapter checks that it belongs inside the exact composer. A failed verification keeps Copy available when recording was safely allowed; unknown writability still blocks recording. The installer had not been rebuilt at the Stage 13B.4 checkpoint. Use the [Stage 13B.4 checklist](stages/STAGE-13B.4.md#15-owner-acceptance-checklist) for schema 3 diagnostics and the optional fixed-transcript development test. That fixture avoids paid requests for held dictation, but still records microphone audio; the manual Voice drawer remains the normal provider path. Copy shows Copied and dismisses after 500 ms only after confirmed success.

## Stage 13B.3 diagnostic and Copy update

The diagnostic now prints JSON reliably through Windows terminal pipes and reports an error instead of silently exiting when no valid report is returned. The owner has supplied Teams and Word reports; their recording/insertion limitations remain under investigation. After Copy succeeds, the voice overlay shows Copied and closes after about half a second. Failed copying keeps the transcript available for retry. Restart the development app to load the Copy change; the existing installer has not been rebuilt. See [Stage 13B.3](stages/STAGE-13B.3.md).

## Stage 13B.2 diagnostic handoff

Development startup has been recovered and tested with an isolated profile. Teams, Word, Notepad and Chrome/Edge voice acceptance still needs the [owner checklist](stages/STAGE-13B.2.md#16-owner-assisted-manual-test-checklist). The existing installer has not been rebuilt with these changes.

To collect a diagnostic without recording, run `npm run voice:diagnose` from the project after building the native helper, then focus an empty disposable editor within eight seconds. It prints sanitized control metadata and a reason code; it does not read text, window titles, field values, clipboard or credentials, insert text, or change settings. It prints one report; a read-only Chrome Document or a Pane lacking focus or text support can trigger bounded additional focus observations. Return the full `focusEvidence`, including any per-sample `rangeEvidence`. Keep the editor focused for seven seconds beyond the countdown. For Teams, use `npm.cmd run voice:diagnose -- --teams` instead of a countdown. Within 45 seconds, click the empty authorized self-chat composer and keep its blinking caret focused for 10 seconds. The report includes `targetWait` explaining whether Teams was observed. Return `editorRangeScopeVerified` and `rangeEvidence` too; exact `editorOwnsDocumentRange: false` can coexist with verified descendant containment. The range evidence compares enclosing-element relationships without reading content. These observations cannot authorize insertion. `insertionAuthorized: false` is deliberate; an adapter candidate cannot establish safe automatic insertion. The [browser fixture](fixtures/voice-editors.html) has empty writable controls plus read-only and password controls. Leave the password field empty. See the checklist before any live recording or provider call.

## Stage 13B.1 voice and selected-app changes

Teams and Word currently use explicit Copy when automatic insertion cannot be verified. A writable Word-style Document may record only if accessibility exposes a verified writable range. Read-only/protected documents remain blocked. Focus your writable field, then hold the shortcut again after a veto. There is no automatic Retry action or automatic recording.

Review and error overlays have a larger readable surface with Copy transcript (when text exists) and Close. Listening keeps the compact waveform. If verification fails after a paste attempt, check the editor before copying to avoid duplicate text.

In Settings > Apps, Choose an app opens a themed searchable menu. Search friendly names or executable names, or enter a valid executable ending in .exe. Choose a result, then Add app. Duplicates and safety-blocked or explicitly disabled apps cannot be added. Adding to the list does not override per-app safety rules. Removing an app applies immediately; clearing the list requires confirmation. An empty restricted list blocks all external capture and Push-to-Talk.

Actual Teams/Word/browser insertion was not verified in this stage. See [compatibility](compatibility-matrix.md) and [the stage report](stages/STAGE-13B.1.md).


This guide covers the Windows x64 [v1.0.0 prerelease](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.0.0). The installer is unsigned and production updates are disabled.

## Install and open the app

Exit TypeEase from the tray before upgrading. Verify the 180,137,013-byte installer against SHA-256 `d956cdb87263b7c85204733c3202a8d56cfeae42ed572c426767d44c2db72fe3`. Run it, choose a per-user install folder and optional desktop shortcut, then open TypeEase AI from the Start Menu. Windows may show a publisher or SmartScreen warning for this unsigned build. A clean-VM installation is still pending.

The app opens a dashboard rather than a separate onboarding wizard. Open Settings → AI to configure writing. The default OpenAI/model selection is only a preference, not a working connection. New users receive no API key. Reinstalling on the same Windows account retains that account's configuration under `%APPDATA%\typeease-ai`.

![Actual General and About settings; not an installer recording](media/installation-policy.gif)

## Add your own key and choose a model

1. Open Settings → AI. Choose your provider and open its configuration drawer.
2. Enter your own provider key and save it. Enter any required region, endpoint or model fields for that provider. Keep the key private.
3. Use Test connection. It makes a provider request and may use account quota.
4. Use Change provider for your default provider and Change model for its model. Search the list, use its pricing filters or refresh discovery where available. If necessary, enter a supported model ID manually. A “free” filter is not a billing guarantee.
5. Try a short synthetic passage before using a real document.

The 12 writing options are OpenAI, OpenRouter, Google Gemini, Anthropic, Qwen, Z.AI, DeepSeek, Groq, Grok (xAI), Cerebras, Mistral and Custom OpenAI-compatible. Grok has its own provider entry. Custom endpoints require your own compatible server configuration. Saving a key does not prove every model on that account is available.

![Actual provider switching; no key entry, connection test or model selection](media/ai-providers.gif)

Keys are encrypted through Windows safeStorage and kept out of renderer state. If OS encryption is unavailable, the app refuses to store a plaintext key. Transcription shares the saved OpenAI or Groq key for the selected voice provider; selecting another writing provider does not configure voice automatically.

## Improve selected text

Select text in a supported app and click the floating Improve button or press your Capture selected text shortcut. The normal capture range is at least three words and 12 characters, up to 4,000 characters. Password controls, excluded apps and unsafe selections are rejected.

Choose Improve, read the result and use Show changes to compare it with the source. Use Apply only while the original target remains valid. If you change focus, selection or source text, Copy may be the only safe option. Copy places the reviewed result on your clipboard; paste it yourself where appropriate. Never assume a preview has changed your document.

![Improve and output language in the real popup with an offline mock provider](media/improve-writing.gif)

Eight writing clips run the development popup controller with synthetic selections and an offline mock provider. The other eight writing clips show illustrative result states. Settings clips use an isolated profile. These clips demonstrate the interface. Live AI quality, real microphone use and editor insertion require separate tests. Two silent WebM walkthroughs are also available. [Improve and switch output language](media/improve-writing.webm) · [Select an AI provider](media/ai-providers.webm)

## Grammar, style and tone

Choose Fix Grammar for grammar/spelling, Professional for formal wording or Friendly for a warmer message. Under More, use Simplify, Shorten, Rewrite, Expand or Change Tone. Expanded text can add details you did not intend; review it. Variation chips and More let you compare alternatives before choosing a result.

| Feature | Example task | Actual popup UI preview with mocked output |
| --- | --- | --- |
| Fix Grammar | Correct “She go to the meeting yesterday.” | ![Mock grammar result](media/fix-grammar.gif) |
| Professional | Make a file request more formal. | ![Mock professional result](media/professional.gif) |
| Friendly | Warm up an acknowledgement. | ![Mock friendly result](media/friendly.gif) |
| Simplify | Replace “commence” with “start.” | ![Mock simplify result](media/simplify.gif) |
| Shorten | Trim a long introduction. | ![Mock shorten result](media/shorten.gif) |
| Rewrite | Try another phrasing for a meeting notice. | ![Mock rewrite result](media/rewrite.gif) |
| Expand | Add context to a short meeting note. | ![Mock expand result](media/expand.gif) |
| Change Tone | Ask for a document update politely. | ![Mock tone result](media/change-tone.gif) |
| More Variations | Compare clear and friendly drafts. | ![Mock variation chips](media/more-variations.gif) |

These previews show results. A recording of selection, opening every menu, invoking generation and a verified Apply/Copy is still pending.

## Translate or change script

Use the output-language dropdown at the bottom of the writing popup. “Same as input” preserves the input language; choose Hindi or English explicitly when needed. For example, select “The meeting starts tomorrow morning,” choose Hindi, then review the result before applying or copying it.

![Mock English-to-Hindi result](media/translation.gif)

Roman Hinglish is Hindi written in Latin letters, often mixed with English. For script conversion, use More → transliteration and select the explicit Hindi direction. Devanagari → Roman Hindi can turn “कल सुबह बैठक होगी।” into a Roman Hindi rendering; the reverse direction requests Devanagari. This feature handles the Hindi script pair, not arbitrary language pairs. Translation can change the language; transliteration changes its script.

![Mock results for both Hindi transliteration directions](media/transliteration.gif)

Always check names, meaning and script. Script validation can reject known-invalid output; it does not certify language quality.

## Custom instructions, personal style and dictionary

Use the popup's custom instruction action for a passage-specific request such as “Use short sentences.” Review the output before accepting it.

![Mock custom-instruction result](media/custom-instructions.gif)

In Settings → Writing Style, enable personalization and choose tone and length. Save general instructions there if you want them considered in later supported actions. Add brand names or specialist terms in Personal dictionary, for example “TypeEaseAI.” Edit or remove them when no longer needed. Protected vocabulary is checked, but you should still compare the result with the original.

![Actual saved synthetic style, instructions and dictionary preferences](media/personalization.gif)

The settings recording does not establish how a live provider follows the preferences. Personal-style and protected-term generation recordings remain pending.

## Smart Reply

Select a message and choose Smart Reply under More. Choose Professional Reply, Friendly Reply, Short Reply, Polite Reply or Custom Reply. Review the draft, copy it and paste it into your own reply. The action does not send a message and does not replace the selected source.

![Mock Professional and Friendly Reply results, both Copy-only](media/smart-reply.gif)

## Summarize and Explain

For a long passage, choose Summarize, then Short Summary, Detailed Summary or Key Points. For unfamiliar wording, choose Explain Simply or Detailed Explanation. Review and copy the result. These actions are Copy-only, including when the source happens to be editable.

![Mock summary result](media/summarize.gif)

![Mock explanation result](media/explain.gif)

For read-only content, select accessible text and press your capture shortcut to open the action chooser without requesting AI immediately. Capture depends on the editor's accessibility support. Scanned PDFs, images and inaccessible selections are unsupported. These clips illustrate the interface.

## Configure Voice Typing

1. Open the Voice typing drawer in the main window and enable Voice typing.
2. Choose OpenAI or Groq transcription and an available transcription model. Save that provider's key in Settings → AI.
3. Choose a Spoken language hint, or Auto detect. This helps recognition; it does not decide the final output language.
4. Choose Preferred output language. Keep original transcript with Original mode returns the transcription without a writing conversion. An explicit output language or an improvement mode uses the configured writing provider.
5. In the manual drawer, press Record to request microphone access, speak a synthetic sentence, then Stop & transcribe. Review the result and Copy. Cancel or closing the drawer stops recording. Recording is limited to two minutes and 8 MB.

![Actual shortcut, spoken-English and output-Hindi settings; no audio recording](media/voice-settings.gif)

The audio is sent to the chosen transcription provider. The app does not save recordings to disk. Use an empty test document for your first recording. A visible recording indicator is required; this stage has no real waveform or microphone demonstration.

## Hold to dictate

In Settings → Shortcuts, choose Ctrl+Space, Ctrl+F9, Ctrl+F10 or Ctrl+F11. Existing legacy shortcuts remain until you change them. Choose a 200–350 ms activation threshold; the default is 300 ms. Modifier-only shortcuts are unsupported.

Hide the main TypeEase window, focus a safe empty editor, hold your configured shortcut past the threshold and speak. Release either key to stop and transcribe. The floating indicator shows the recording session. Push-to-Talk is paused while TypeEase's main window has focus, including while you configure shortcuts. A third key or target change can cancel a session. Ctrl+Space can conflict with an IME; try another approved preset.

The physical shortcut, waveform, hold/release and live transcription recording remain pending. The settings GIF shows configuration only.

## Output languages and automatic insertion

Spoken Hindi → preferred Hinglish requests Roman Hindi output. Spoken English → preferred Hindi requests Devanagari. Urdu requests Perso-Arabic output. Explicit conversion requires a configured writing provider as well as the transcription provider. Review Unicode, script and meaning before using the result; live multilingual quality is unverified in this stage.

Automatic insertion is off by default. Enable it in Settings → Shortcuts → Push to Talk Voice Typing if you want insertion into supported controls. Native Edit/Notepad, verified UIA/hosted editors and a restricted Word NativeOM adapter are implemented. All require the original target, text, caret and selection to remain verifiable. The owner previously reported Notepad working; new physical regression checks and Teams/Word insertion, clipboard restoration and Undo still need acceptance.

Teams, browsers, Word, Outlook, VS Code and other unsupported voice targets remain Copy-only. Enabling automatic insertion cannot add an adapter. TypeEase never presses Enter or Send for a dictated message.

## App restrictions and defaults

In Settings → Apps, choose a global writing mode, then assign a different mode to a specific process if needed. For example, use Friendly by default and Professional for your Notepad test entry. This changes the default action, not an editor's insertion capability.

![Actual per-app and global mode settings](media/per-app-modes.gif)

Enable Restrict to selected apps and add the processes where you want capture and held dictation allowed. Exclusions, locked safety policies and per-app detection rules still apply. Changing these settings invalidates active capture/PTT work. Capture rules offer app-dependent automatic, clipboard, shortcut-only or off behavior; clipboard capture is not an unrestricted fallback.

![Actual selected-app restriction settings](media/selected-apps.gif)

## History, Dashboard and privacy

History is on by default and retention is Forever. Settings → Privacy can disable saving future writing text or choose 7, 30 or 90 days. Expired entries are removed on startup. Turning history off does not delete earlier entries; Clear history requires explicit confirmation and deletes saved entries. Local history is not encrypted. Usage metadata can remain when text history is disabled.

![Actual privacy and retention settings](media/privacy.gif)

Open History to search and filter saved entries, copy a result or delete an entry. Dashboard shows local usage. Smart Reply, Summarize and Explain do not save their text to writing history. A populated history/search/filter recording remains pending; this clip shows an empty profile.

![Actual empty History and Dashboard](media/history-dashboard.gif)

Writing sends the chosen passage and relevant preferences to your configured provider. Transcription sends audio to OpenAI or Groq. Optional voice conversion sends text to the writing provider. Disabling local history does not make these features offline.

## Themes, tray and auto-start

Choose Dark, Light or Follow Windows in Settings → Appearance. Follow Windows tracks the system theme; the clip records its selection on this machine, not a Windows theme change.

![Actual theme settings](media/themes.gif)

Closing the main window hides it to the tray. Use its tray menu to reopen or exit. Launch at sign-in in Settings → General applies to the installed app. The recording kept startup off and blocked OS registration writes. Tray interaction and a real sign-in cycle remain pending.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| A new installation has no connected provider | Expected for a fresh Windows user/profile. Enter your own provider key. Choosing a provider/model alone supplies no credential. |
| Reinstalling kept earlier connections | Development and installed builds normally use the same `%APPDATA%\typeease-ai` folder. NSIS retains user data. This is the existing user's data, not evidence that a key was bundled. Stage 13B verified a fresh extracted-installer profile separately. |
| A provider connection fails | Confirm the key belongs to that provider/account, the endpoint/region and model are correct, billing/quota is available and the network works. Save a corrected key and retry explicitly. Do not post the key in a bug report. |
| “Cannot verify safe insertion. Use Copy.” | Transcription can succeed while target/caret verification fails. Review and Copy. Teams and browser composers have no safe voice insertion adapter in this build. |
| Automatic insertion never runs | It is off by default. Check Settings → Shortcuts, allowed-app rules and the supported target. A preference change cannot enable insertion in an unsupported editor. |
| Push-to-Talk does not start | Enable voice, configure a transcription key/model, hide the main window, check app restrictions and hold an approved shortcut past its threshold. Another app/IME may own the shortcut. |
| Voice output uses the wrong script | Check Spoken language separately from Preferred output language and the writing provider used for conversion. Preserve/original makes no conversion. Review the returned text; known-invalid output should stay out of automatic insertion. |
| Apply is unavailable | The selection may have changed or the action is Copy-only. Capture a fresh supported selection, or copy the reviewed result manually. |
| No text is captured | Check selection length, app policy and accessibility. Verify the capture combination in Settings > Shortcuts. Password fields, scans and inaccessible editors remain unsupported. |
| Installer warns about an unknown publisher | The prerelease installer is unsigned. Verify its source and checksum; there is no signed production release in this stage. |
| Update controls are disabled | Production updates are intentionally disabled until a trusted release source and signing publisher are configured. No automatic update is promised. |

See the [compatibility matrix](compatibility-matrix.md), [stage report](stages/STAGE-13B.md) and [exact pending recording steps](MEDIA-RECORDING-PLAN.md). The [SDD PDF](TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.pdf) explains the implementation.
