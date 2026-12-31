# TypeEase AI user guide

This guide covers the Windows x64 v1.1.2 experimental prerelease. Screenshots show v1.1.1, so the dashboard and voice controls may look different. The [earlier 1.1.0 release](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.1.0) has a shorter recording path. Stop well before two minutes on that version.

## Install and open the app

Check that the installer name and SHA-256 match the checksum for the same version. Exit TypeEase AI from its tray menu before upgrading. The unsigned installer uses your Windows account, offers a folder and desktop shortcut, and creates a Start menu entry. If Windows blocks the file, stop and check its origin. Keep your existing profile backed up before testing an upgrade. Uninstall retains app data.

Start TypeEase AI and follow the setup guide. Configure providers in Settings. Try a sentence in a disposable Notepad document first.

## Follow the three-step setup guide

![First launch of the packaged app](images/v1.1.1-setup.png)

1. Open the guide on Dashboard. Choose how to connect and configure your writing provider when you are ready.
2. Choose **Try Offline Demo** to compare a sample correction without an API key or a provider request.
3. Follow the first-edit instructions in a blank Notepad document. You can close the guide and return to its steps from Dashboard.

![Earlier v1.1 setup guide showing an offline grammar example](media/grammar.webp)

Standard v1.1.2 uses API keys. Open **Settings → AI** to connect or change providers at any time.

## Shortcuts

Click Capture selected text under Settings → Shortcuts, press a new combination and choose Save. Cancel keeps your current choice. Reset restores Ctrl + Alt + Space. Choose separate voice combinations for Push-to-Talk and Hands-free. If another app owns a combination, pick another. The Windows key is unnecessary.

## Add your own key and choose a model

1. Open Settings → AI. Choose your provider and open its configuration drawer.
2. Enter your own provider key and choose Save key. Enter the region, server address or model if the provider asks for it. Keep the key private.
3. Use Test connection. It makes a provider request and may use account quota.
4. Use Change provider for your default provider and Change model for its model. Search the list, use its pricing filters or refresh discovery where available. If necessary, enter a supported model ID manually. A “free” filter is not a billing guarantee.
5. Try a short synthetic passage before using a real document.

The 12 writing options are OpenAI, OpenRouter, Google Gemini, Anthropic, Qwen, Z.AI, DeepSeek, Groq, Grok (xAI), Cerebras, Mistral and Custom OpenAI-compatible. Grok has its own provider entry. Custom endpoints require your own compatible server configuration. Saving a key does not prove every model on that account is available.

![Actual provider switching; no key entry, connection test or model selection](media/ai-providers.gif)

Keys are encrypted through Windows safeStorage and kept out of renderer state. If OS encryption is unavailable, the app refuses to store a plaintext key. Transcription shares the saved OpenAI or Groq key for the selected voice provider; selecting another writing provider does not configure voice automatically.

## Improve selected text

![Writing popup with a mock provider](images/v1.1.1-writing.png)

Select text in a supported app and click the floating Improve button or press your Capture selected text shortcut. You can select anything from one word to 4,000 characters. For a single word or a very short phrase, the popup waits until you choose to check the spelling or translate it. Numbers and symbols alone are not accepted. The floating button appears from a length you choose in Settings → General; the shortcut can capture eligible short selections. Password controls, excluded apps and unsafe selections are rejected.

Choose Improve, read the result and use Show changes to compare it with the source. Use Apply only while the original target remains valid. If you change focus, selection or source text, Copy may be the only safe option. Copy places the reviewed result on your clipboard; paste it yourself where appropriate. Never assume a preview has changed your document.

![Improve and output language in the real popup with an offline mock provider](media/improve-writing.gif)

Eight writing clips run the development popup controller with synthetic selections and an offline mock provider. The other eight writing clips show illustrative result states. Settings clips use an isolated profile. These clips demonstrate the interface. Live AI quality, real microphone use and editor insertion require separate tests. Two silent WebM walkthroughs are also available. [Improve and switch output language](media/improve-writing.webm) · [Select an AI provider](media/ai-providers.webm)

If the provider needs longer than eight seconds, the popup says that it is still working. Cancel stops waiting and brings back your last result. A cancelled request can still be billed by the provider. Nothing is sent again until you choose it.

## Use the popup with the keyboard

1. Select text and press your capture shortcut. The popup opens and your editor keeps the focus.
2. Press the same shortcut again. The focus moves into the popup. No second request is sent.
3. Tab and Shift + Tab move between the controls. Arrow keys move inside a group, a menu or the language list. Enter or Space chooses.
4. Apply returns to your editor first and replaces the text only if it is still selected. Esc goes back one step, then closes the popup and returns to your editor.

If you hold a key down for too long, nothing is changed. Let go and choose Apply again.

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

Open Voice typing in the main window and turn it on. Choose the spoken language and the language of the text. The provider, model, microphone and longest recording are under Recording and transcription. Switching dictation modes preserves the output language. Use Fast Dictation with Keep original to skip the writing provider. Check translations for missing sentences. Output conversion or rewriting can use your writing provider and incur additional charges.

- **Push-to-Talk** — Focus the editor, hold Ctrl + Space past the delay (300 ms by default), wait for Listening and speak. Release to finish. A short tap can cancel preparation.
- **Hands-free** — Assign an available key such as Ctrl + F9. Press once to start and again to stop. You can also use Stop in the overlay.
- **Lock** — While holding, click Lock before releasing the keys. Continue dictating and click Stop when finished.
- **Cancel** — Use Cancel to discard the active session. Requests already sent may still be billed. If the overlay disappears unexpectedly, check the editor and any review before starting again.
- **Switching windows** — Recording stops at once. What you said so far is kept for five minutes and nothing is sent. Press Transcribe to turn it into text for review and Copy, or Discard to delete it. TypeEase does not insert this text by itself.

## Long recordings and review

![Transcript review with sample text](images/v1.1.1-review.png)

Two minutes is the default. Change it with Longest recording. Five, ten and fifteen minutes are experimental. Stop before the limit. A full fifteen minutes can end in the middle of a sentence, so capped results require review. Extended audio is split into minute-sized pieces. Each can incur a separate transcription charge after Stop.

Check names, numbers and punctuation against the original before using Smart Formatting. If pieces are missing, review what survived. Confirm Retry only if you want failed pieces sent again. Recovery is temporary, in memory, and can expire after five minutes. This applies to every length, including the two-minute default. If the service may already have processed the audio, TypeEase asks before it sends it again. Copy useful text before closing, discarding or leaving the app. Quitting, sleep and lock delete a kept recording. An interrupted recorder may have no recoverable result.

The owner confirmed insertion in Notepad, Teams, Word 2010, WhatsApp Desktop and the ChatGPT desktop app. Try short single-line text in Word 2010. Other Word versions remain unverified. In Teams, wait for the caret in the message box and check the draft before sending. Multiple lines or over 500 characters may require Copy.

Automatic insertion starts off. Only enable it for editors you trust. The original app, focus, identity, caret and content must still qualify. Partial results, limits, large text and unsupported editors may require Copy and manual paste. Check the destination before pasting. Never repeat an uncertain insertion without checking the document.

## App restrictions and defaults

In Settings → Apps, choose a global writing mode, then assign a different mode to a specific process if needed. For example, use Friendly by default and Professional for your Notepad test entry. This changes the default action, not an editor's insertion capability.

![Actual per-app and global mode settings](media/per-app-modes.gif)

Enable Restrict to selected apps and add the processes where you want capture and held dictation allowed. Exclusions, locked safety policies and per-app detection rules still apply. Changing these settings invalidates active capture/PTT work. Capture rules offer app-dependent automatic, clipboard, shortcut-only or off behavior; clipboard capture is not an unrestricted fallback.

![Actual selected-app restriction settings](media/selected-apps.gif)

## History, Dashboard and privacy

New profiles start with history off and a seven-day retention preference. Check existing profiles separately. Settings → Privacy can disable saving future writing text or choose 7, 30 or 90 days. Expired entries are removed on startup. Turning history off does not delete earlier entries; Clear history requires explicit confirmation and deletes saved entries. Local history is not encrypted. Usage metadata can remain when text history is disabled.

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
| “TypeEase cannot replace text here.” or a similar note about Copy | Transcription can succeed while target/caret verification fails. Review and Copy. Teams and browser composers vary by control. Check the field before pasting to avoid duplicates. |
| Automatic insertion never runs | It is off by default. Check Settings → Shortcuts, allowed-app rules and the supported target. A preference change cannot enable insertion in an unsupported editor. |
| Push-to-Talk does not start | Enable voice, configure a transcription key/model, hide the main window, check app restrictions and hold an approved shortcut past its threshold. Another app/IME may own the shortcut. |
| Voice output uses the wrong script | Check Spoken language separately from Language of the text and the writing provider used for conversion. Fast Dictation with Keep original skips conversion. Review the returned text; known-invalid output should stay out of automatic insertion. |
| Apply is unavailable | The selection may have changed or the action is Copy-only. Capture a fresh supported selection, or copy the reviewed result manually. |
| No text is captured | Check selection length, app policy and accessibility. Verify the capture combination in Settings > Shortcuts. Password fields, scans and inaccessible editors remain unsupported. |
| Installer warns about an unknown publisher | The prerelease installer is unsigned. Verify its source and checksum; there is no signed production release in this stage. |
| Update controls are disabled | Production updates are intentionally disabled until a trusted release source and signing publisher are configured. No automatic update is promised. |

See the [compatibility matrix](compatibility-matrix.md) for editor limitations.

## Uninstall

Exit TypeEase AI from its tray menu. Open Windows Settings → Apps → Installed apps, select TypeEase AI and choose Uninstall. Setup retains your TypeEase profile, including saved connections and history. If you want to remove your data, first disconnect connections and clear History inside TypeEase. Back up anything you want to keep before removing the remaining TypeEase profile.

[Full media library](media) · [v1.1.2 release notes](RELEASE-NOTES-v1.1.2.md)
