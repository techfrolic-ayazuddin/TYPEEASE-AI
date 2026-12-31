# TypeEase AI

Select a sentence in a Windows app, review a suggested edit, then **Apply** it in place or **Copy** it back. TypeEase AI can also translate a selection, draft a reply or turn speech into text using your own AI provider.

If TypeEase can record in a field but cannot verify the insertion point, review the transcript and choose **Copy**.

Under **Voice typing**, choose the language you speak and the language you want. **Fast Dictation** translates without rewriting. Choose **Keep original** with Fast to skip the writing provider. **Smart Dictation** can format and translate together. Smart can use the original words if optional formatting fails with Keep original. Changing modes preserves your language choice. Leave **Review Before Insert** off for automatic delivery at a verified caret. With review on, choose **Show text** to read, edit or copy. Edits disappear when the panel loses focus. Explicit translation or rewrite failures stay in review.

**[Download for Windows x64](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/download/v1.1.2/TypeEase-AI-Setup-1.1.2.exe)** · [v1.1.2 prerelease](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.1.2) · [Website](https://typeeaseai.netlify.app/) · [Install and set up](#install-and-set-up) · [Build from source](#build-from-source)

[![Watch the 55-second TypeEase AI walkthrough, from the first grammar check to editing a selection and setting up voice typing](docs/media/walkthrough.gif)](https://raw.githubusercontent.com/techfrolic-ayazuddin/TYPEEASE-AI/main/docs/media/walkthrough.mp4)

[Watch or download the walkthrough](https://raw.githubusercontent.com/techfrolic-ayazuddin/TYPEEASE-AI/main/docs/media/walkthrough.mp4) · MP4, 55 seconds, 2.3 MB, silent with on-screen instructions

The walkthrough opens with the v1.1 setup guide. At **0:20**, the website recording shows an earlier popup translating a Hindi–English sentence and applying the edit. At **0:46**, the video returns to v1.1 for voice settings.

## What's new in v1.1.2

**Experimental prerelease.** ChatGPT sign-in is disabled in the installer. A previous recording stopped just after Listening began. Generated audio checks passed, but the original failure remains unexplained. Long sessions can increase memory use. Windows installation and upgrade checks are pending.

Version 1.1.2 keeps your output language when you switch dictation modes and shows your voice setup on the dashboard. It checks focus between short typing steps and gives more specific guidance if text cannot be verified. See the [changelog](CHANGELOG.md) and [release notes](docs/RELEASE-NOTES-v1.1.2.md).

## Key features

- **Edit a draft.** Fix grammar and spelling, change the tone, or use **Actions** to shorten, expand or rewrite a selection. **Show changes** marks added and removed words.
- **Work across languages.** Translate text, or use **Hindi script** to switch between Roman Hindi and Devanagari without changing the language.
- **Respond to a message.** Use **Smart Reply**, **Summarize** or **Explain** on selected text. These actions produce a result you can copy. You send any reply yourself.
- **Personalize edits.** Add writing preferences and dictionary terms, set rules for individual apps and choose whether to save writing history.
- **Dictate a draft.** Record a short clip, review the transcript and copy it. You can choose the spoken language and output language separately.

## Demo videos

| Writing | Settings |
| :---: | :---: |
| [![Translate a selection and apply it, 26 seconds](docs/media/selection-demo.gif)](https://typeeaseai.netlify.app/media/TypeEase-AI-Hero-Clean.mp4) | [![Switch AI providers, 13 seconds](docs/media/providers-demo.gif)](https://typeeaseai.netlify.app/media/ai-providers.webm) |
| [![Improve a draft using a prepared example, 10 seconds](docs/media/draft-demo.gif)](https://typeeaseai.netlify.app/media/improve-writing.webm) | [![Set spoken and output languages, 9 seconds](docs/media/voice-languages-demo.gif)](https://typeeaseai.netlify.app/media/voice-settings-preview.webm) |

These clips open on the product website. The older popup calls **Actions** *More*. “Improve a draft” uses sample text and an offline mock provider. The settings clips use a separate profile and show configuration only.

## Screenshots

| Offline grammar example | Voice typing controls |
| :---: | :---: |
| [![The v1.1 guide corrects “The files is ready” to “The files are ready”](docs/media/grammar.webp)](docs/media/grammar.webp) | [![The v1.1 voice panel with transcription provider, model and language settings](docs/media/voice-typing.webp)](docs/media/voice-typing.webp) |

[Browse the full gallery](docs/media) for earlier screenshots and illustrative examples.

## Install and set up

1. Download the Windows x64 installer and [SHA-256 checksums](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/download/v1.1.2/SHA256SUMS-v1.1.2.txt) from the [v1.1.2 prerelease](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.1.2). The installer is unsigned, so Windows may show a publisher warning. Updates are manual. Before upgrading, back up important settings and exit TypeEase from the tray. Use the same Windows account and check provider settings after restarting.
2. Open PowerShell in the download folder. Compare the hash below with the installer entry in `SHA256SUMS-v1.1.2.txt` before running the file.

   ```powershell
   Get-FileHash .\TypeEase-AI-Setup-1.1.2.exe -Algorithm SHA256
   ```

3. Run the installer and open **TypeEase AI** from the Start menu. On the Dashboard, choose **Try a sample** and then **Fix Grammar**. This prepared example works offline without an API key.
4. To edit your own text, continue through the guide or open **Settings → AI**. Choose **Configure** next to your provider, or **Set up** for the default provider. Enter your API key and choose **Save securely**.
5. Select **Test connection**, then **Refresh models**. Choose a text model your account can access and select **Make default** if needed.

### Supported AI providers

| Task | Provider options |
| --- | --- |
| Writing and translation | OpenAI, OpenRouter, Google AI Studio (Gemini), Anthropic Claude, Alibaba Qwen, Z.ai (GLM), DeepSeek, Groq, Grok (xAI), Cerebras, Mistral AI or a custom OpenAI-compatible endpoint |
| Voice transcription | OpenAI or Groq. Configure its key in **Settings → AI** and select it separately in **Voice typing**. |

### Privacy and costs

Opening the popup on editable text can start a paid request. Your writing provider receives the selection, instructions, preferences and enabled dictionary entries. Transcription sends audio to your selected voice provider. Providers may charge for retries and retain data under their own policies.

Windows encrypts saved keys. Local writing history, if enabled, is unencrypted. Writing history starts off on new profiles, though activity details such as app, time and action can remain on the PC. Review **Settings → Privacy** and **Settings → Apps** before working with sensitive text.

## Use TypeEase AI

### Make your first edit

1. Open a blank Notepad document and type the practice sentence from the guide.

   > Please send me the project report when it ready.

2. Select the sentence and press <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>Space</kbd>, or click the floating **Improve** button if it appears.
3. Choose **Fix Grammar** and **Show changes**. Check whether the edit adds the missing “is” before “ready.”
4. Choose **Apply** to replace the selection when TypeEase can verify that the editor and text are unchanged. Otherwise, choose **Copy** and paste the result yourself.

### Try voice typing

Open **Voice typing** in the title bar, enable it and choose a transcription provider and model. Click **Record**, speak, then click **Stop & transcribe**. Keep the window focused. The standard limit is two minutes. Extended dictation offers experimental 5, 10 and 15-minute limits and can send multiple requests after Stop. Review the transcript before copying it.

Outside TypeEase, hold <kbd>Ctrl</kbd> + <kbd>Space</kbd> for Push-to-Talk, wait for **Listening**, speak and release. In **Settings → Shortcuts**, you can assign a separate **Hands-free** shortcut. Press it once to start and again to stop. Choose **Lock** to continue after releasing Push-to-Talk. If the indicator still shows recording, click **Stop** to transcribe or **Cancel** to discard the clip.

Review the original transcript before using Smart Formatting. Recovery and selective retry are available for eligible interrupted sessions.

Automatic insertion is off by default. The owner confirmed insertion in Notepad, Teams, Word 2010, WhatsApp Desktop and the ChatGPT desktop app. Other fields and versions can behave differently. Firefox support is partial. Check the field before pasting if insertion is uncertain. See the [compatibility matrix](docs/compatibility-matrix.md) for earlier editor tests.

## Build from source

Use Windows x64 with Git, Node.js 22.12 or later, npm and the .NET 10 SDK. The desktop app uses Electron, React, TypeScript and Vite. A C# helper handles Windows integration.

```powershell
git clone https://github.com/techfrolic-ayazuddin/TYPEEASE-AI.git
cd TYPEEASE-AI
npm ci
npm run dev
```

The `predev` script prepares the native helper. Run the following commands from the repository root.

### Tests and builds

| Command | What it does |
| --- | --- |
| `npm test` | Run the Vitest suite. Live provider tests are opt-in. |
| `npm run native:test` | Run the .NET helper tests. Use a disposable Windows session because some tests change the clipboard. |
| `npm run lint` | Run ESLint with zero warnings allowed. |
| `npm run typecheck` | Check the main process and renderer TypeScript projects. |
| `npm run build` | Type-check and build the production app. |
| `npm run dist` | Build and verify the Windows x64 installer in `release/`. |

To skip the native tests that exercise the desktop clipboard, run this instead of `npm run native:test`.

```powershell
dotnet test native/TypeEase.Agent/TypeEase.Agent.sln --filter 'FullyQualifiedName!~ClipboardVaultTests&FullyQualifiedName!~ReplacementClipboardTests'
```

## Contributing

[Open an issue](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/issues) with the TypeEase version, Windows version, editor and steps to reproduce the problem. Use sample text and remove API keys, personal drafts and transcripts from screenshots or logs.

For a pull request, keep the change focused, add a regression test for a bug fix and list the checks you ran. For changes to selection or voice behavior, include the editor you tested and whether you used **Copy**, **Apply** or automatic insertion.

## Documentation and license

- [User guide](docs/USER-GUIDE.md) · [Product website](https://typeeaseai.netlify.app/)
- [Architecture](docs/architecture.md) · [IPC protocol](docs/ipc-protocol.md) · [Software design](docs/SDD.md) ([PDF](docs/TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.pdf))
- [Codex Evidence Pack](docs/codex-evidence/README.md) · [MIT license](LICENSE)
