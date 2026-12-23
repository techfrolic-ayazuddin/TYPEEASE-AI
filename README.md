<img src="resources/icon.png" alt="TypeEase AI logo" width="64">

# TypeEase AI

**Write Anywhere. Improve Everywhere.**

Voice Typing in v1.1.0 works best for short passages. Stop well before two minutes. Reaching the recording limit can discard the audio. Extended dictation is under local testing for v1.1.1.

The [local development changes](docs/stages/STAGE-15B.md) keep two minutes as the default and finish a usable clip for review at the limit. The [performance review](docs/stages/STAGE-15I.md) covers startup, voice capture and memory limits. The published installer is unchanged.

The [local application checks](docs/stages/STAGE-15J.1.md) cover the writing popup fix and generated dictation. Real microphone and editor compatibility checks remain open.

TypeEase AI is a Windows desktop writing assistant. Select text in an editor to open the writing popup, or hold your Push-to-Talk shortcut to dictate. Review the result before copying it or applying it to a verified target.

## Download for Windows

[Download TypeEase AI for Windows x64](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/download/v1.0.0/TypeEase-AI-Setup-1.0.0.exe) · [Release notes](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.0.0) · [SHA-256 checksums](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/download/v1.0.0/SHA256SUMS.txt)

The v1.0.0 prerelease installer is unsigned and is 180,137,013 bytes. Windows may show a publisher or SmartScreen warning.

## Key features

### Improve, fix grammar and rewrite

Polish a draft, fix grammar and spelling, or choose Professional or Friendly. The More menu offers additional actions such as Simplify, Shorten, Expand and Rewrite. Compare variations before using a result.

### Translate and transliterate

Choose an output language in the popup, or explicitly switch between Roman Hindi and Devanagari. Review language output before using it.

### Smart Reply, Summarize and Explain

Draft a reply, condense a long selection or ask for a plain-language explanation. Copy the result when you are ready to use it. You send replies from your own app.

### Personalize your writing

Set a preferred style, add custom instructions or protect terms with your personal dictionary. Settings also include app controls, shortcuts, themes and history.

### Voice typing

Hold your configured shortcut to dictate using OpenAI or Groq. Use Copy when TypeEase cannot verify a safe insertion target. Supported targets and behavior vary by editor. [Compatibility matrix](docs/compatibility-matrix.md)

## Application preview

![TypeEase AI writing popup showing an illustrative English-to-Hindi result](docs/media/translation.png)

![TypeEase AI provider settings captured in an isolated profile](docs/media/ai-providers.png)

The translation screenshot shows an illustrative mock result. The writing popup video uses synthetic text and an offline mock provider. Settings previews use an isolated profile. The gallery includes mock and illustrative demonstrations. [Writing popup video](docs/media/improve-writing.webm) · [Provider settings video](docs/media/ai-providers.webm) · [Full demonstration gallery](docs/media)

## Quick installation

Compare the installer's SHA-256 with the release checksum. Run the installer, then open TypeEase AI from the Start menu. In **Settings → AI**, select a provider, configure your own API key and test the connection. Editing and voice can use different providers. [User Guide](docs/USER-GUIDE.md)

## Getting Started for Developers

Use Windows x64, Git, Node.js 22.12 or later with npm, and the .NET 10 SDK. The SDK is needed for building and testing the native Windows helper. Installer users can follow the installation steps above.

```powershell
git clone https://github.com/techfrolic-ayazuddin/TYPEEASE-AI.git
cd TYPEEASE-AI
npm ci
npm run dev
```

`npm run dev` prepares the native helper through the predev script. Run the rest of the commands from the repository root.

| Command | Purpose |
| --- | --- |
| `npm run build` | Type-check and build the Electron application for production. |
| `npm test` | Run the JavaScript and TypeScript automated tests. |
| `npm run native:test` | Run the .NET helper tests. Use a disposable Windows session because some tests exercise the clipboard. |
| `npm run typecheck` | Check TypeScript types. |
| `npm run lint` | Run ESLint. |
| `npm run dist` | Generate and verify the Windows x64 installer in `release/`. |

## Technology and documentation

Electron, React, TypeScript and Vite power the desktop app. A C#/.NET helper handles native Windows integration.

- [Software Design Document](docs/SDD.md) and [PDF](docs/TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.pdf)
- [User Guide](docs/USER-GUIDE.md) and [compatibility matrix](docs/compatibility-matrix.md)
- [Architecture](docs/architecture.md) and [IPC protocol](docs/ipc-protocol.md)

## Built with Codex

See the [Codex Evidence Pack](docs/codex-evidence/README.md) for development, testing and release evidence. See the [product website](https://typeeaseai.netlify.app/) for feature walkthroughs. Confirm editor compatibility before using Apply or automatic voice insertion in a new app. Use Copy when target verification is unavailable.

## License

[MIT](LICENSE)


## Stage 15C offline capture

Standard dictation remains limited to two minutes and 8 MiB per recording. The development check `node tests/audio/check.cjs` uses generated audio in Electron to verify WAV boundaries through 15 minutes. It requires no microphone or provider account.

## Stage 15D offline transcription

The development branch tests up to 15 minutes of generated WAV audio through simulated OpenAI and Groq requests. Standard Voice Typing uses one WebM file and stops at two minutes or 8 MiB. Run `npx --no-install vitest run tests/unit/segmented-transcription.test.ts` for the offline checks.

## Stage 15E dictation recovery

In this development build, a failed optional voice formatting step keeps the original for five minutes. Copy it or retry formatting when available. A retry can cost extra. Extended dictation also supports timed gaps and individual audio retries.

## Extended dictation (Beta)

In the local development app, open Voice typing and select 5, 10 or 15 minutes under Extended dictation. Select 2 minutes to return to standard recording. Stop or the selected limit starts transcription. Each minute or part of a minute can generate a separate paid request. Extended results require review and explicit Copy. Copy important text before the five-minute review expires. Discard ends recovery immediately. Physical microphone and live provider acceptance are pending. The published v1.1.0 installer is unchanged.
