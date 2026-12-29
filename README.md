<img src="resources/icon.png" alt="TypeEase AI" width="64">

# TypeEase AI

Select text in a Windows app, improve or translate it, then review the result before you **Apply** or **Copy**. Voice Typing turns speech into text using the transcription provider you configure.

**v1.1.1 experimental prerelease** for Windows x64. The installer is unsigned. Check its SHA-256 before opening it. ChatGPT sign-in is disabled in the installed app.

**[Download for Windows x64](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/download/v1.1.1/TypeEase-AI-Setup-1.1.1.exe)** · [SHA-256](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/download/v1.1.1/SHA256SUMS-v1.1.1.txt) · [Release notes](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.1.1) · [Product website](https://typeeaseai.netlify.app/)

[![Watch the silent 55-second TypeEase AI walkthrough](docs/media/walkthrough.gif)](https://raw.githubusercontent.com/techfrolic-ayazuddin/TYPEEASE-AI/main/docs/media/walkthrough.mp4)

The walkthrough shows the v1.1 setup guide, an earlier popup translating and applying an edit, and the voice settings. The Windows installer is unsigned. Verify its SHA-256 before running it. The earlier [v1.1.0 release](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.1.0) has a shorter recording limit.

## What's new in v1.1.1

A previous recording stopped just after Listening began. Generated audio checks passed, but the original failure remains unexplained. Long sessions can increase memory use. Windows installation and upgrade checks are pending.

Version 1.1.1 adds a three-step setup guide with an offline example, a keyboard-accessible writing popup, and explicit spelling or translation for short selections. Voice Typing adds Lock, experimental extended dictation up to 15 minutes, Smart Formatting and review of recoverable recordings or partial transcripts. See the [changelog](CHANGELOG.md) and [release notes](docs/RELEASE-NOTES-v1.1.1.md).

## Writing and languages

Improve a draft, fix grammar, change tone, shorten or expand text, or compare rewrites. Translate into another language or use **Hindi script** to switch between Roman Hindi and Devanagari. Smart Reply, Summarize and Explain offer results you can copy. Writing Style, Custom AI Instructions and Personal Dictionary let you set preferences.

[![Improve a draft using a prepared sample and mock provider](docs/media/draft-demo.gif)](https://typeeaseai.netlify.app/media/improve-writing.webm)

## Voice Typing and shortcuts

| Action | Shortcut |
| --- | --- |
| Capture selected text | **Ctrl + Alt + Space** by default. Press again to focus the writing popup. |
| Push-to-Talk | Hold **Ctrl + Space**, wait for Listening, speak, then release. |
| Hands-free | Assign a separate combination in Settings → Shortcuts. Press once to start and again to stop. |

All three shortcuts can be changed. The voice overlay also offers Lock, Stop and Cancel when applicable. Use [the compatibility matrix](docs/compatibility-matrix.md) to check where verified insertion is available. Extended recording uses separate requests and remains experimental.

[![Configure spoken and output languages in a disposable profile](docs/media/voice-languages-demo.gif)](https://typeeaseai.netlify.app/media/voice-settings-preview.webm)

More demos are in the [User Guide](docs/USER-GUIDE.md) and [media library](docs/media).

[![Translate a selection and apply it, 26 seconds](docs/media/selection-demo.gif)](https://typeeaseai.netlify.app/media/TypeEase-AI-Hero-Clean.mp4)

[![Switch AI providers, 13 seconds](docs/media/providers-demo.gif)](https://typeeaseai.netlify.app/media/ai-providers.webm)

## Install and set up

1. Compare the downloaded installer with its published checksum. In PowerShell, run `Get-FileHash .\TypeEase-AI-Setup-1.1.1.exe -Algorithm SHA256`.
2. Install for your Windows account. Open TypeEase AI from Start and follow the guide. Choose an AI provider, add your own API key and select a model.
3. In a blank Notepad test document, select a sentence, press the capture shortcut and choose Improve or Fix Grammar. Use Apply if available or Copy and paste yourself.

**Writing providers** include OpenAI, OpenRouter, Gemini, Anthropic, Alibaba Qwen, Z.ai, DeepSeek, Groq, Grok (xAI), Cerebras, Mistral and a custom OpenAI-compatible endpoint. **Transcription** uses OpenAI or Groq with separate provider and model settings. Provider charges and limits apply.

## Privacy and limitations

New profiles start with History and automatic voice insertion off. Saved API keys use Windows-backed encryption. Requested writing sends the selected text and relevant preferences to your chosen provider. Voice transcription sends recorded audio after Stop, and optional conversion can send the transcript to the writing provider. Local writing history, if enabled, is unencrypted. Copy changes the clipboard. Password fields and restricted apps are blocked.

Review results and keep important dictation short. Physical first-hold reliability, long-session memory and compatibility across editors are still under verification. Word, Teams and browser composers may require Copy and manual paste where recording itself is permitted.

## Build from source

Use Windows x64, Node.js with npm and the .NET 10 SDK. Run these from the repository root.

```powershell
npm install
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
npm run dist
```

Exit the development app before packaging. Use a disposable Windows session for integration tests. Keep generated installers outside Git.

## Documentation and license

- [User Guide](docs/USER-GUIDE.md) · [Compatibility](docs/compatibility-matrix.md) · [Changelog](CHANGELOG.md)
- [Software Design Document PDF](docs/TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.pdf) · [Editable Markdown](docs/SDD.md) · [Architecture diagrams](docs/diagrams/README.md)
- [Built with Codex · Competition Evidence Pack](docs/codex-evidence/README.md) · [MIT license](LICENSE)