# Stage 7: Multi-provider AI integration

**Status:** Complete in code and unit-tested. Live-verified end-to-end with **OpenRouter** using the user's
own key (streaming, model discovery, connection test, English + Hinglish). The other ten providers are
implemented and unit-tested with mocked HTTP; live testing is pending a key for each.

## Goal

TypeEase AI is no longer OpenAI-only. A provider **registry** + adapters let the user connect any of 11
providers with their own key, pick a default provider and model, discover models (with free/paid filters),
and use them for every writing mode. The popup, language detection, script guard, cache, cancellation,
timeout and Apply are unchanged — only the provider behind `AIService` varies.

Out of scope (later stages): real AI variations / "More variations" (next stage), SQLite history (Stage 9),
subscriptions, accounts, backend proxy, application allow-list.

## Providers

| Provider         | Protocol            | Base URL                                        | Auth                                        | Discovery               | Free tier                 |
| ---------------- | ------------------- | ----------------------------------------------- | ------------------------------------------- | ----------------------- | ------------------------- |
| OpenAI           | Responses API       | api.openai.com (SDK)                            | Bearer `sk-`                                | `/models`               | No                        |
| OpenRouter       | OpenAI chat         | openrouter.ai/api/v1                            | Bearer `sk-or-v1-`                          | `/models` + **pricing** | Yes (`:free`)             |
| Google AI Studio | **Gemini native**   | generativelanguage.googleapis.com/v1beta        | `x-goog-api-key` `AIza`                     | `/models`               | Yes (gated)               |
| Anthropic Claude | **Messages native** | api.anthropic.com/v1                            | `x-api-key` + `anthropic-version` `sk-ant-` | `/models`               | No                        |
| Alibaba Qwen     | OpenAI chat         | dashscope-intl…/compatible-mode/v1              | Bearer `sk-`                                | `/models`               | Trial quota; region-bound |
| Z.ai (GLM)       | OpenAI chat         | api.z.ai/api/paas/v4                            | Bearer                                      | `/models`               | Varies                    |
| DeepSeek         | OpenAI chat         | api.deepseek.com                                | Bearer `sk-`                                | `/models`               | No                        |
| Groq             | OpenAI chat         | api.groq.com/openai/v1                          | Bearer `gsk_`                               | `/models`               | Yes (rate-limited)        |
| Cerebras         | OpenAI chat         | api.cerebras.ai/v1                              | Bearer `csk-`                               | `/models`               | Yes (rate-limited)        |
| Mistral AI       | OpenAI chat         | api.mistral.ai/v1                               | Bearer                                      | `/models`               | Yes (Experiment)          |
| Custom           | OpenAI chat         | user-provided (https, or http localhost in dev) | Bearer                                      | `/models`               | —                         |

Endpoints verified against official docs on 2026-12-05. **Model IDs are volatile**, so the app prefers live
`GET /models` discovery + manual entry; the registry holds only a small confirmed curated fallback and never
invents prices (only OpenRouter reports pricing, so only its models get free/paid; everywhere else is
"unknown" until the catalog says otherwise).

## Architecture

```
AIService ──provider()/modelId()──▶ AIManager (active provider + model from settings)
  AIManager.provider() →  openai → OpenAIProvider (Responses)         ┐
                          openai-chat → OpenAICompatibleProvider      │ one normalized AIProvider
                          gemini → GeminiProvider (native SSE)        │ (start/language/delta/restart/done)
                          anthropic → AnthropicProvider (native SSE)  ┘
  keys: SecretStore (one encrypted key per provider id, migrates the Stage 5 single key)
  discovery: models/discovery.ts (per-protocol /models parsers; OpenRouter pricing → free/paid/unknown) + cache
  test: lists models (no text, no tokens) → connection state
```

| File                                                      | Role                                                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `ai/providers/registry.ts`                                | The one place naming providers, endpoints, auth, curated models, capabilities                    |
| `ai/providers/openai-compatible-provider.ts`              | Chat Completions transport (8 providers, swappable base/key/model)                               |
| `ai/providers/gemini-adapter.ts`, `anthropic-adapter.ts`  | Native Gemini / Claude adapters (their own request + SSE)                                        |
| `ai/providers/sse.ts`, `fetch-adapter.ts`, `transport.ts` | SSE reader, plain-text streamer, auth headers + URL validation                                   |
| `ai/models/discovery.ts`                                  | `/models` parsers (OpenRouter pricing, OpenAI-list, Gemini, Anthropic), free/paid classification |
| `ai/ai-manager.ts`                                        | Active-provider resolution, per-provider status, key save/test/remove, discovery cache, config   |
| `storage/secret-store.ts`, `secret-persistence.ts`        | Multi-provider encrypted keys (`secrets.json` → `keys.{providerId}`)                             |
| `shared/ai/providers.ts`                                  | Shared types (descriptors, statuses, catalog, state)                                             |
| `renderer/.../settings/sections/AiSection.tsx`            | Redesigned multi-provider Settings → AI                                                          |

All streaming is normalized to the existing `GenerateEvent` union, so the popup never sees a provider's raw
API shape. Gemini and Anthropic use their own request bodies and SSE event types (not the OpenAI shim).
Open models rarely honour strict JSON schemas, so every non-OpenAI adapter asks for **plain text** and takes
the language badge from on-device detection; the script guard still validates the result.

## Security

- One encrypted key per provider (`safeStorage`); `secrets.json` holds ciphertext only, keyed by provider id.
  The renderer only ever receives a masked key (`••••••••••••abcd`). No plaintext fallback.
- Custom base URLs are validated: https only, except `http://localhost`/`127.0.0.1` in development.
- Connection tests and model discovery never send the user's text (they list models).
- Logs contain provider id, model id, outcome, lengths and latency — never text or keys.
- OpenAI keeps `store: false`. `contextIsolation`/`sandbox`/strict CSP and Zod-validated IPC unchanged.

## Settings → AI (redesign)

Privacy banner · Default-provider card (active provider + model) · provider grid (11 cards with status and
Default/Configure/Set-as-default) · configuration panel per provider (extra fields like Base URL/Region,
key save/replace/remove, Test connection) · model picker (search, All/Free/Paid/Unknown filters, pricing and
context badges, Refresh + last-updated).

## Verification

### Automated

| Check                                                   | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck` / `lint` / `format:check` / `build` | Pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `npm test`                                              | **306** Vitest + 3 skipped (+32): registry, transport (auth + URL validation), SSE reader, discovery parsers (OpenRouter pricing/free/paid/-1 sentinel, non-text filtering, Gemini generateContent filter, Anthropic), Gemini + Anthropic adapters (headers, streaming, error mapping, cancellation, empty), AIManager (per-protocol provider resolution, model selection, multi-key save/mask/remove isolation, base-URL validation, connection test via discovery, discovery cache + free/paid, curated fallback with no network) |
| `dotnet build` / `dotnet test`                          | Pass, 129 xUnit (native helper unchanged in Stage 7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

### Live (user's own OpenRouter key, 2026-12-05)

| Step                                  | Result                                                                             |
| ------------------------------------- | ---------------------------------------------------------------------------------- |
| Save key (Settings → AI → OpenRouter) | ✅ masked `••••••••••••a775`, encrypted                                            |
| Set as default + Test connection      | ✅ **connected** via real `GET /models` (420 models, no text sent)                 |
| Model discovery + free filter         | ✅ 420 models; free list identified (`:free` + zero-price)                         |
| Improve (English) in Notepad          | ✅ real streaming, "need" → "needs"                                                |
| Improve (Hinglish)                    | ✅ "…aane me…" → "…aane mein…", stayed Latin-script Hinglish (script guard passed) |

The normalized events, cache, cancellation, timeout, script guard and Apply are shared with Stages 5–6, so
they behave identically regardless of provider.

## Bugs found and fixed

- `maxOutputTokens` took a whole `ModelConfig`; the fetch adapters only have a cap, so it now takes a cap number.
- `SecretStore` was single-key; refactored to per-provider with a migration from the Stage 5 `openaiApiKey`.

## Limitations

- **Live-tested: OpenRouter only.** OpenAI, Gemini, Anthropic, Qwen, Z.ai, DeepSeek, Groq, Cerebras, Mistral
  and Custom are implemented and unit-tested with mocked HTTP but **not** live-tested (no keys). `RUN_LIVE_AI_TESTS`
  covers OpenAI; a per-provider live harness is pending.
- Model IDs and free status change over time; the app relies on live discovery. Curated fallback IDs are a
  best-effort snapshot (2026-12-05) and may age.
- Gemini/Anthropic native adapters stream plain text (no structured JSON); the badge uses on-device detection.
- Qwen keys are region-bound; the Base URL field must match the key's region. Z.ai model-list population and
  free SKUs were not confirmed live.
- The `TYPEEASE_AI_PROVIDER=compatible` dev flow now pre-selects the "custom" provider from env; the shipping
  default remains OpenAI (Responses API).
