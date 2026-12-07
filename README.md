# TypeEase AI

**Write anywhere. Improve everywhere.** TypeEase AI is a Windows desktop writing assistant for
English, Hindi and Hinglish.

Stage 10 is on the review branch. On Windows, select text with the mouse and click **Improve**, or press **Ctrl+Alt+Space**. The floating assistant detects the language locally and streams a rewrite from your selected provider and model.

The four tabs offer Improve, Fix Grammar, Professional and Friendly. The header’s **More actions** menu adds Simplify, Shorten, Rewrite, Expand and Change Tone. Choose Polite, Confident, Apologetic, Persuasive or Concise under Change Tone. The **More** control beside the variation chips requests two alternatives. Choose an output language to translate, or use **Show changes** to compare a result with the selection.

Settings → Apps sets the initial writing mode globally or for a particular executable. Settings → Appearance offers Dark, Light and Follow Windows. History supports text search and filters by mode, language, app and date. See the [Stage 10 verification record](docs/stages/STAGE-10.md) for compatibility results and outstanding checks.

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
| Apply or copy            | **Apply** replaces the selected text in the app (undo in the target app); **Copy** copies it                                     |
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

Preferences, window state and the local SQLite database live in the app’s user data folder. When writing history is enabled, copying or applying a result can save the original and improved text locally. Settings → Privacy controls history and retention. Usage events record metadata. Technical logging excludes selected and generated text.

**Apply** asks the native helper to verify the foreground window, process, focused field and captured selection before replacement. The helper checks clipboard ownership before restoration. If replacement fails, the result stays open and **Copy Instead** requires a click. Undo depends on the target application.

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

## Stage 10.5B

Stage 10.5B adds More Actions > Smart Reply (five styles), Summarize (three types) and Explain (two types). These actions are always Copy-only: review the result, explicitly copy it and choose where to paste. They never send messages. Source/result text from these actions is not added to History, including when Keep History is enabled; usage remains metadata-only.

For readable non-editable selections, use Ctrl+Alt+Space. Safe UI Automation capture opens an action chooser without requesting AI. Availability depends on the application's accessible selection; password fields, excluded apps and Windows security restrictions still apply. There is no OCR or forced clipboard capture for unknown apps. Scanned PDFs are unsupported. The existing minimum of three words / 12 characters and maximum of 4,000 characters still apply; select a shorter passage when needed. See [Stage 10.5B](docs/stages/STAGE-10.5B.md) for implementation evidence and unverified native compatibility checks.

## Stage 10.5A

More Actions > Custom Instructions opens a keyboard editor (2,000 characters). Generate uses the active provider and model. Entering the editor makes that capture Copy-only; capture again before Apply. Settings > Writing Style offers optional tone, length, language, writing instructions and protected vocabulary. Personalization starts off. Saved language is offered explicitly in the popup and never translates automatically. Preferences stay in local settings and relevant enabled instructions accompany explicit AI requests. Custom instructions are session-only and are not saved in history. See [the Stage 10.5A record](docs/stages/STAGE-10.5A.md) for verification and remaining checks.
