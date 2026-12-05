# TypeEase AI

**Write anywhere. Improve everywhere.** TypeEase AI is a Windows desktop writing assistant for
English, Hindi and Hinglish.

This repository is at **Stage 8: AI variations, comparison and Settings → AI redesign**. It contains the secure Electron app (Dashboard, History,
Settings, tray) and a native Windows helper, `TypeEase.Agent.exe` (C# .NET 10), that captures selected text
from other apps. Select text with the mouse and a small **Improve** button appears next to it; click it (or
press **Ctrl+Alt+Space**) and a floating assistant opens next to the selection. TypeEase AI detects the
language on your device (English, Hindi, Hinglish, mixed Hindi-English and 15+ others), sends the text to the
**AI provider you choose** with **your own API key**, and streams an improved version **in the same language
and script**. Switch between Improve, Fix Grammar, Professional and Friendly, or pick an output language to
translate. Try a variation (Professional, Friendly, Simple, Polite, Concise, Natural) or **More** for two
alternatives, compare any version with your original (**Show changes**), then click **Apply** to replace the
original text in the app (Ctrl+Z there undoes it) or **Copy** it. Variations are generated only when you click
them and are remembered for that selection, so switching back costs nothing. You can pause detection from the tray, choose per-app behaviour in Settings → Apps, and
inspect detection results in Settings → Advanced → Compatibility Lab.

**Bring your own provider.** Connect any of 11 providers in Settings → AI, each with its own key: OpenAI,
OpenRouter (with free `:free` models), Google Gemini, Anthropic Claude, Alibaba Qwen, Z.ai (GLM), DeepSeek,
Groq, Cerebras, Mistral, or a custom OpenAI-compatible endpoint. Pick a default provider and model, discover
models live, and filter by Free / Paid. Every provider runs through the same modes, language detection and
Apply. (Generation was live-verified with OpenRouter in Stage 7; Stage 8 variations are verified with the
deterministic provider because the available test key is no longer valid. The other providers are
implemented and unit-tested.)

## Requirements

- Windows 10/11 (64-bit)
- Node.js 22 and npm 11
- .NET 10 SDK (builds the helper; running it needs the .NET 10 Desktop Runtime)

## Getting started

```sh
npm install
npm run dev
```

`npm run dev` first builds the native helper if its sources changed (`resources/native/`). The app opens at
1100×720 (minimum 900×600). In development, press **F12** for DevTools.

## Using the app

| Action                   | How                                                                                                                              |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Navigate                 | Sidebar, or **Ctrl+1** Dashboard, **Ctrl+2** History, **Ctrl+3** / **Ctrl+,** Settings                                           |
| Search history           | **Ctrl+K**                                                                                                                       |
| Collapse/expand sidebar  | **Ctrl+B** or the panel button in the title bar                                                                                  |
| Hide to tray             | Close button (✕), or Dashboard → Hide to tray                                                                                    |
| Reopen                   | Left-click the tray icon, or tray menu → **Open TypeEase AI**                                                                    |
| Quit completely          | Tray menu → **Exit**, or Settings → Advanced → Quit                                                                              |
| Component library (dev)  | Sidebar → Developer → Design Preview                                                                                             |
| Connect a provider       | Settings → AI → **Add a provider** → Configure → paste your API key → **Save securely** → **Test connection** → **Make default** |
| Pick a model             | Settings → AI → **Change model** (search, filter Free/Paid/Unknown, **Refresh models**, or enter a model ID)                     |
| Switch default provider  | Settings → AI → **Change provider**, or **Make default** on a connected provider                                                 |
| Improve selected text    | Select with the mouse → click **Improve**; or select any way and press **Ctrl+Alt+Space**                                        |
| Use the assistant        | Pick a mode or a variation chip, **More** for two alternatives, change the output language, **Show changes**                     |
| Apply or copy            | **Apply** replaces the selected text in the app (Ctrl+Z to undo); **Copy** copies it                                             |
| Keep the assistant open  | Pin it (header); drag it by the header to move it                                                                                |
| Close the assistant      | ✕, click anywhere outside it, or switch to another app                                                                           |
| See captures (dev)       | Sidebar → Developer → Selection Debug                                                                                            |
| Turn the button off      | Settings → General → Text selection                                                                                              |
| Pause / resume / disable | Tray menu (Pause 15 min, 1 hour, until resumed; Resume; Disable) or Settings → General                                           |
| Per-app behaviour        | Settings → Apps (Auto, Auto + clipboard, Shortcut, Off)                                                                          |
| Detection diagnostics    | Settings → Advanced → Compatibility Lab                                                                                          |

Launching TypeEase AI again while it is running brings the existing window to the front.

## Scripts

| Command                | Purpose                                                      |
| ---------------------- | ------------------------------------------------------------ |
| `npm run dev`          | Run the app with hot reload                                  |
| `npm run build`        | Typecheck and build production bundles into `out/`           |
| `npm run typecheck`    | TypeScript checks for main/preload and renderer              |
| `npm run lint`         | ESLint (zero warnings)                                       |
| `npm test`             | Vitest unit tests                                            |
| `npm run format`       | Prettier                                                     |
| `npm run icons`        | Regenerate app and tray icons                                |
| `npm run dist`         | Build a Windows installer with electron-builder (`release/`) |
| `npm run native:build` | Publish the C# helper to `resources/native/`                 |
| `npm run native:test`  | Run the helper's xUnit tests                                 |
| `npm run test:all`     | Vitest + xUnit                                               |

Live OpenAI tests are opt-in and cost a few cents: `RUN_LIVE_AI_TESTS=1` and `OPENAI_API_KEY=sk-...`, then
`npx vitest run tests/live`. `npm test` never calls a provider — all provider adapters and discovery are
tested against mocked HTTP.

## Data and privacy

TypeEase AI stores only your preferences (`settings.json`) and window position in
`%APPDATA%\typeease-ai\`, plus technical logs in `%APPDATA%\typeease-ai\logs\`. Captured text stays in
memory and is never written to logs or disk. Password fields are never read. When the clipboard is used to
read a selection, your clipboard content (text, HTML, images) is restored afterwards. The assistant writes
to the clipboard only when you click **Copy**.

**Apply** replaces the selected text through the native helper only after you click it, and only if the app, the focused field and the selection still match what was captured; otherwise it copies the result instead. Your clipboard is restored afterwards (a Ctrl+C during Apply is kept), and the target app's own Ctrl+Z undoes the change.

**AI and your text:** the selected text is sent to your chosen AI provider only when you click **Improve** (or
press Ctrl+Alt+Space), using your API key (OpenAI requests use `store: false`). Each provider's API key is
encrypted with Windows (Electron safeStorage) in `secrets.json`, keyed per provider, and is never shown again;
settings and logs never contain it. Connection tests and model lists never send your text. Custom endpoints
must be HTTPS. Logs never contain your text. No telemetry is collected.

## Documentation

- [AGENTS.md](AGENTS.md): rules for AI coding agents and contributors
- [docs/architecture.md](docs/architecture.md): processes, IPC, security, design system
- [docs/ipc-protocol.md](docs/ipc-protocol.md): Electron ↔ native helper JSON-RPC contract
- [docs/compatibility-matrix.md](docs/compatibility-matrix.md): which apps are verified
- [docs/stages/STAGE-01.md](docs/stages/STAGE-01.md), [STAGE-02.md](docs/stages/STAGE-02.md), [STAGE-03.md](docs/stages/STAGE-03.md), [STAGE-04.md](docs/stages/STAGE-04.md), [STAGE-05.md](docs/stages/STAGE-05.md), [STAGE-06.md](docs/stages/STAGE-06.md), [STAGE-07.md](docs/stages/STAGE-07.md), [STAGE-08.md](docs/stages/STAGE-08.md): stage scope and verification
