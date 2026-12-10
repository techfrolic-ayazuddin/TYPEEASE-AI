<img src="resources/icon.png" alt="TypeEase AI logo" width="64">

# TypeEase AI

**Write Anywhere. Improve Everywhere.**

Select a passage, choose an action and review the result. TypeEase AI can improve writing, translate, draft replies and transcribe speech using the providers you configure. It asks the native Windows helper to verify a target before changing text.

## Download for Windows

[![Download for Windows](https://img.shields.io/badge/Download_for_Windows-v1.0.0_prerelease-6948d7)](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/download/v1.0.0/TypeEase-AI-Setup-1.0.0.exe)

The unsigned Windows x64 1.0.0 prerelease installer is 180,137,013 bytes. Its SHA-256 is `d956cdb87263b7c85204733c3202a8d56cfeae42ed572c426767d44c2db72fe3`. Windows may show a publisher or SmartScreen warning.

## Application preview

![Writing popup with an offline mock response](docs/media/improve-writing.gif)

Eight writing clips run the development popup controller with synthetic selections and an offline mock provider. The other eight writing clips show illustrative result states. Settings clips use an isolated profile. These clips demonstrate the interface. Live AI quality, real microphone use and editor insertion require separate tests. Two silent WebM walkthroughs are also available. [Improve and switch output language](docs/media/improve-writing.webm) · [Select an AI provider](docs/media/ai-providers.webm)

## Quick installation

Download the Windows x64 installer and compare its SHA-256 with the [release checksum](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/download/v1.0.0/SHA256SUMS.txt). See the [release notes](https://github.com/techfrolic-ayazuddin/TYPEEASE-AI/releases/tag/v1.0.0). Run the installer, open TypeEase AI from the Start menu, and configure your own provider key in Settings → AI. [User guide](docs/USER-GUIDE.md)

## Core writing features

### Improve Your Writing

Clean up a draft while keeping its meaning. Select a sentence such as “i has sent teh file to the team,” choose Improve and review the result. The walkthrough requests an output-language change using the offline provider.

![Improve popup and output-language change with the offline mock provider](docs/media/improve-writing.gif)

Use Apply only when the original selection is still valid; otherwise use Copy. No clip applies text to an external editor.

### Fix Grammar

Correct grammar and spelling. For example, select “She go to the meeting yesterday” and choose Fix Grammar.

![Mock grammar correction UI preview](docs/media/fix-grammar.gif)

### Professional

Make a work message more formal. Select “Send me that file soon please” and choose Professional.

![Mock professional writing UI preview](docs/media/professional.gif)

### Friendly

Use a warmer tone. Select “Your request has been received today” and choose Friendly.

![Mock friendly writing UI preview](docs/media/friendly.gif)

### Simplify

Replace difficult wording with plain language. Open More and choose Simplify for a passage such as “Please commence the review process today.”

![Mock simplify result UI preview](docs/media/simplify.gif)

### Shorten

Trim unnecessary words. Choose Shorten for a long introduction such as “I am writing to let you know that the draft is ready.”

![Mock shorten result UI preview](docs/media/shorten.gif)

### Rewrite

Try another way to express the same point. Choose Rewrite, then compare the result with your original.

![Mock rewrite result UI preview](docs/media/rewrite.gif)

### Expand

Turn a short note into a fuller draft. Choose Expand for “The meeting starts at three today,” then check any added details before using them.

![Mock expand result UI preview](docs/media/expand.gif)

### More Variations

Compare alternative phrasings in the popup. Select a variation chip or request More, then review the chosen result.

![Mock variation chips and alternate result UI preview](docs/media/more-variations.gif)

### Change Tone

Choose a tone for the current passage. For example, turn a direct request into a polite one. This clip previews the result; opening and choosing the tone menu still needs a workflow recording.

![Mock polite tone result UI preview](docs/media/change-tone.gif)

## Languages

### Translation

Use the popup's output-language dropdown to keep the input language or request another language. For example, translate “The meeting starts tomorrow morning” into Hindi. Hindi, English and Roman Hinglish have separate script handling; provider output still needs review.

![Mock English to Hindi translation UI preview](docs/media/translation.gif)

### Hindi and Roman Hinglish Transliteration

Transliteration changes the script of Hindi text. Choose the explicit Roman Hindi → Devanagari or Devanagari → Roman Hindi direction under More. The preview shows both directions; it is not a live language-quality test.

![Mock Hindi and Roman Hindi transliteration UI preview](docs/media/transliteration.gif)

## Personalization

![Actual writing-style, instruction and dictionary settings using synthetic preferences](docs/media/personalization.gif)

### Custom AI Instructions

Give a passage an instruction such as “Use short sentences.” Use the popup instruction action for a one-off request, or save a preference in Settings → Writing Style.

![Mock custom-instruction result UI preview](docs/media/custom-instructions.gif)

### Personal Writing Style

Enable personalization in Settings → Writing Style and choose your preferred tone and length. For example, use Friendly and Concise for short updates. The settings clip shows this configuration; its effect on generated text remains a pending recording.

### Personal Dictionary and protected vocabulary

Add names such as “TypeEaseAI” in Settings → Writing Style → Personal dictionary. The app checks protected vocabulary during generation. Review results because this guard cannot guarantee every provider response preserves every term. The clip shows the saved synthetic term; an end-to-end preservation recording remains pending.

## Smart Reply, Summarize and Explain

### Smart Reply

Select a message such as “Can we meet on Friday afternoon?” and choose Smart Reply, then Professional Reply or Friendly Reply. Review and copy the draft. TypeEase AI does not send it.

![Mock professional and friendly reply UI previews with Copy-only results](docs/media/smart-reply.gif)

### Summarize

Select a passage and choose a short, detailed or key-points summary. For example, reduce a meeting notice to its date and next steps. Results are Copy-only.

![Mock short summary UI preview](docs/media/summarize.gif)

### Explain

Select unfamiliar wording and choose Explain Simply or Detailed Explanation. For example, ask what “p95 latency” means. Results are Copy-only.

![Mock plain explanation UI preview](docs/media/explain.gif)

Read-only capture depends on the application's accessible selection. Use your Capture selected text shortcut (Ctrl+Alt+Space by default). Scanned images and inaccessible selections are unsupported. The previews do not verify capture from a browser, PDF reader or Teams.

## Voice Typing

### Manual Voice Typing

Enable Voice typing, select OpenAI or Groq transcription and save your own key for that provider in Settings → AI. Open the manual voice drawer, press Record, speak, stop and review before copying. Audio is sent to the chosen cloud transcription provider; it is not an offline recognizer.

### Push-to-Talk Voice Typing

For Push-to-Talk, configure an approved shortcut, hide the main window, focus your test editor, hold the shortcut past its threshold, speak and release either key.

The voice overlay appears as a compact pill above the taskbar. Preparing appears while the microphone starts. Listening shows a timer and an audio-responsive waveform. When TypeEase cannot verify insertion, the overlay keeps the transcript available through Copy. [Editor compatibility and acceptance status](docs/compatibility-matrix.md).

Automatic insertion is off by default. Adapters cover standard Win32 Edit, modern Notepad, verified UIA/hosted text editors and a restricted Word NativeOM path. The new Teams and Word paths still need actual editor acceptance. Unsupported or unverifiable insertion targets remain Copy-only. “Cannot verify safe insertion. Use Copy.” means the original target or caret could not be safely verified. It does not mean transcription failed.

The floating waveform, physical hold/release, microphone, direct insertion, clipboard restoration and Undo demonstrations are pending. See the [37-item recording plan](docs/MEDIA-RECORDING-PLAN.md).

### Preferred Voice Output Language

![Actual Voice Typing settings for spoken and output language](docs/media/voice-settings.gif)

Spoken language is a recognition hint. Preferred output language controls the final text. Explicit output conversion uses the configured writing provider. Live checks for Hindi speech to Roman Hinglish, English speech to Hindi and Urdu output remain pending.

## AI Provider and Model Selection

![Actual provider switching between unconfigured OpenAI, Groq and Grok xAI](docs/media/ai-providers.gif)

The build includes OpenAI, OpenRouter, Google Gemini, Anthropic, Qwen, Z.AI, DeepSeek, Groq, Grok (xAI), Cerebras, Mistral and a custom OpenAI-compatible endpoint. Choose a provider in Settings → AI, configure it, then use Change model. Model availability and provider billing depend on your account. The clip shows switching only; key setup, model selection and a connection test are pending recordings.

## Application preferences

### Per-App Writing Preferences

Choose a global default and assign a different default to a selected app. For example, use Friendly globally and Professional in a test Notepad entry. The clip shows settings, not a captured action using the app's default.

![Actual global and per-app writing-mode settings](docs/media/per-app-modes.gif)

### Restrict to selected apps

Enable the restriction in Settings → Apps and add the processes where you want TypeEase AI to operate. Existing exclusions and safety rules still apply. This clip adds a synthetic Notepad entry; blocked-app behavior still needs a recording.

![Actual selected-app restriction configuration](docs/media/selected-apps.gif)

### Light, Dark and System Themes

Choose Dark, Light or Follow Windows in Settings → Appearance.

![Actual dark, light and Follow Windows theme settings](docs/media/themes.gif)

The tray can reopen the app or exit it. Closing the main window hides it to the tray. Settings → General controls launch at sign-in for the packaged app. Tray interaction and Windows sign-in behavior remain pending recordings.

## Privacy and security

Writing actions send the selected text and relevant instructions to your chosen provider. Voice sends the recorded clip to OpenAI or Groq; optional conversion/improvement also uses the writing provider. Review provider policies before sending sensitive content.

Keys are stored separately using Electron safeStorage on Windows and are used only in the main process. They are not returned to the interface. Settings and local history live under `%APPDATA%\typeease-ai`. Local history is not encrypted by this build. History is on by default with retention set to Forever; turning it off does not remove existing entries. Use Clear history when you want to delete saved entries. Usage metadata can still be kept when text history is off.

![Actual history and retention preferences](docs/media/privacy.gif)

Stage 13B checked the installer payload, current public-file candidates and all reachable Git blobs. No actual credentials were identified. The only key-pattern matches were reviewed synthetic unit fixtures. An isolated launch from the extracted installer had 12 unconfigured providers, empty history, no saved personal instructions or dictionary, and no transcription key. Pattern scans have limits; the [stage report](docs/stages/STAGE-13B.md) records the scope.

## History and Dashboard

![Actual empty History and Dashboard screens in an isolated profile](docs/media/history-dashboard.gif)

History provides search, filters, Copy and deletion for saved entries. Dashboard shows local usage counts. Try a synthetic writing action before exploring them. The preview shows empty states. Populated history, search and filters remain pending recordings.

## Installation

Obtain the approved Windows x64 installer when a public release is available. For the local owner-review build, verify the checksum in the [Stage 13B.15 build report](docs/stages/STAGE-13B.15.md), run the installer and choose its per-user location and shortcut options. Launch TypeEase AI from the Start menu. The unsigned installer may prompt Windows security warnings; there is no signed publisher claim for this build.

![Actual General and About settings, with startup off and production updates disabled](docs/media/installation-policy.gif)

This clip does not show installation. Clean-VM installation, upgrade and uninstall acceptance remain pending. Reinstalling retains this Windows user's existing settings and keys because application files and user data are separate.

## First-time API key setup

Open Settings → AI, choose a provider, open its configuration drawer, enter your own key and save. Use Test connection, then Change model to select an available model or enter a supported model ID. A provider name or default model appearing on screen does not mean a key is connected. Voice requires OpenAI or Groq transcription credentials separately from choosing a writing provider. Follow the [user guide](docs/USER-GUIDE.md) for details.

## Customizable Global Shortcuts

To change Capture selected text, click the displayed shortcut in Settings → Shortcuts, record a combination and choose Save. Cancel closes the editor and Reset restores the default. If registration fails, the previous working shortcut stays active. The current media set covers the Push-to-Talk settings and predates the capture shortcut editor.

| Action | Shortcut |
| --- | --- |
| Capture selected text | Ctrl+Alt+Space by default. Click the displayed combination in Settings > Shortcuts to record and save a replacement. |
| New Push-to-Talk default | Ctrl+Space |
| Other approved voice presets | Ctrl+F9, Ctrl+F10, Ctrl+F11 |
| Dashboard / History / Settings | Ctrl+1 / Ctrl+2 / Ctrl+3 |
| Settings / History search | Ctrl+, / Ctrl+K |
| Collapse sidebar | Ctrl+B |

Saved legacy voice shortcuts are retained until explicitly changed. Push-to-Talk is paused while the main TypeEase window is focused. Ctrl+Space may conflict with an IME or another app; choose another approved preset if needed.

## Supported applications and limits

Capture, selected-text Apply and voice insertion have different support boundaries. Voice adapters require verified control ownership, writability, identity and caret stability. Stage 13B.4 adds UIA/hosted-editor and Word NativeOM implementations; Teams and Word compatibility remains unverified until owner acceptance. Unsupported insertion retains Copy. Read-only writing results are Copy-only; read-only voice targets, password fields, excluded apps and unverifiable recording targets are rejected. See the [compatibility matrix](docs/compatibility-matrix.md) for evidence by capability.

## Technology stack

Electron, React, TypeScript, Tailwind CSS, Zustand and Zod; a C# Windows helper uses UI Automation and Win32; sql.js provides local SQLite storage. Packaging uses electron-builder and NSIS. The helper is bundled for Windows x64.

## Architecture overview

![System architecture showing Electron, native helper, storage and cloud providers](docs/diagrams/system-architecture.svg)

The main process owns keys, storage, AI and voice sessions. Isolated renderers use typed IPC. The helper captures accessible selections and verifies native text targets. See the [architecture document](docs/architecture.md).

## Built with Codex

Codex helped build the Windows helper and writing workflows, investigate Voice Typing failures, add regression tests, and verify the installer. The owner set requirements, tested real editors, and reported where acceptance still failed. The evidence pack links development prompts and engineering decisions to source, tests, and release checks.

- [Codex Evidence Pack](docs/codex-evidence/README.md)
- [Evidence Pack PDF](docs/codex-evidence/TYPEEASE-CODEX-EVIDENCE-PACK.pdf)
- [Development Lifecycle Mapping](docs/codex-evidence/DEVELOPMENT-LIFECYCLE-MAPPING.md)
- [Testing and QA Evidence](docs/codex-evidence/TESTING-AND-QA-EVIDENCE.md)
- [Model and Reasoning Evidence](docs/codex-evidence/MODEL-AND-REASONING-EVIDENCE.md)

## Technical Documentation

- [Software Design Document (PDF)](docs/TYPEEASE-AI-SOFTWARE-DESIGN-DOCUMENT.pdf)
- [Software Design Document (Markdown)](docs/SDD.md)
- [Architecture Diagrams](docs/diagrams/)
- [User Guide](docs/USER-GUIDE.md)
- [Application Compatibility](docs/compatibility-matrix.md)
- [IPC protocol](docs/ipc-protocol.md)
- [Media manifest](docs/media-manifest.json) and [recording plan](docs/MEDIA-RECORDING-PLAN.md)

## Developer setup

Use Windows with Node/npm and the .NET SDK required by the native projects. Run `npm ci`, then `npm run dev`. PowerShell users can use `npm.cmd` if script policy blocks `npm.ps1`. Native build prerequisites are described in [AGENTS.md](AGENTS.md). Use an isolated development user-data folder for QA. Do not point QA at an owner's existing profile.

## Testing results

The Stage 13B.15 build passed 998 application tests and 335 native tests. Three live-provider tests were skipped and 13 physical clipboard tests were excluded. Verification also matched all 405 saved installer payload files. See the [release verification record](docs/codex-evidence/RELEASE-VERIFICATION.md) for the test scope and fresh-profile results.

## Known limitations

The installer is unsigned and has no production update feed. Live provider and multilingual speech quality depend on external accounts and have not been newly tested here. Physical insertion, clipboard restoration, Undo, tray/sign-in and clean-VM lifecycle checks remain open. Writing clips use mock provider responses or illustrative states; the [recording plan](docs/MEDIA-RECORDING-PLAN.md) lists remaining workflow coverage.

## License

The repository includes an [MIT license](LICENSE). Packaged third-party license notices are verified separately.
