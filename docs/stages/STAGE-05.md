# Stage 5: Real AI engine, automatic language detection, OpenAI integration

**Status:** Complete in code and verified as far as possible without a real OpenAI API key (2026-12-04).
No working key was available on the test machine, so **no successful live generation was run**. See
"Verification" for exactly what was tested how.

## Goal

Select text → Improve → the floating popup detects the language locally, sends the text to OpenAI (Responses
API, streaming, structured output) and streams the improved text in the **same language and script**. Modes
and output language use real AI. The API key is the user's own (BYOK), encrypted with Windows.

Not implemented (later stages): Apply / text replacement (Stage 6), real variations and "More variations"
(Stage 7, chips are disabled with the OpenAI provider), writing history / SQLite, accounts, subscriptions,
backend proxy, application allow-list.

## Architecture

```
PopupController ──generate(request, signal)──▶ AIService (implements AIProvider)
                                                 │ auth block · LRU cache · 20 s timeout · 1 transient retry
                                                 │ script guard → 1 strict retry → "Language may have changed"
                                                 ▼
                                   OpenAIProvider ──▶ OpenAI SDK (responses.create, stream, store:false,
                                   (or MockAIProvider       json_schema strict, reasoning effort, max tokens)
                                    in tests/dev)           via Electron net.fetch (system proxy)
AIConnection: SecretStore (safeStorage/DPAPI, secrets.json) · OpenAI client · status · Test connection
Language: detector.ts (scripts + Hinglish lexicon + tinyld) · script-guard.ts
```

| File                                                        | Role                                                                                                                                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/main/ai/ai-service.ts`                                 | The provider the popup uses; cache, timeout, retries, script guard, auth block, privacy-safe logs                                                                                    |
| `src/main/ai/providers/openai-provider.ts`                  | Responses API streaming; partial-json parsing of `{detectedLanguage, script, text}`; Zod validation                                                                                  |
| `src/main/ai/providers/mock-provider.ts`                    | Stage 4 mock, kept for tests and `TYPEEASE_AI_PROVIDER=mock` (development only)                                                                                                      |
| `src/main/ai/prompts/`                                      | `system.ts` (injection rules, schema rules), `improve/grammar/professional/friendly.ts`, `translate.ts` (preserve vs. translate), `index.ts` (builder, schema, commentary stripping) |
| `src/main/ai/config/models.ts`                              | The only place with model IDs: Fast `gpt-6-luna`, Quality `gpt-6.1-terra` (reasoning effort `none`), token budget                                                                    |
| `src/main/ai/cache.ts`                                      | LRU, 100 entries, 30 minutes, SHA-256 keys                                                                                                                                           |
| `src/main/ai/errors.ts`                                     | SDK/network errors → `offline`, `auth`, `model-access`, `rate-limit` (+ retry-after), `quota`, `server`, `timeout`, `bad-request`, `bad-response`                                    |
| `src/main/ai/ai-connection.ts`                              | Key save/replace/remove, client creation, status events, Test connection (`GET /v1/models/{id}`, no text, no tokens)                                                                 |
| `src/main/storage/secret-store.ts`, `secret-persistence.ts` | safeStorage encryption, masked display, `secrets.json` (ciphertext + last 4 characters)                                                                                              |
| `src/main/language/`                                        | `scripts.ts`, `detector.ts`, `hinglish-lexicon.ts` (~430 words), `script-guard.ts`                                                                                                   |
| `src/shared/ai/`                                            | Languages/scripts, error copy, AI status type                                                                                                                                        |
| Settings → AI                                               | Privacy note, key input (password field), masked key, Test connection, Replace, Remove, Fast/Quality                                                                                 |

### Model choice (checked on developers.openai.com on 2026-12-04)

The planning document's model names are outdated. The official model pages list `gpt-6-luna` ("most
efficient model for focused, high-volume tasks", $0.10/$0.50 per 1M tokens) and `gpt-6.1-terra` ("fast,
efficient", "clear, natural writing", $1/$5). Both support the Responses API, streaming, Structured Outputs
and `reasoning.effort: "none"`. `gpt-6.2-sol/astra` reject `none` and cost more. The SDK's typed list still
contains `gpt-5.4-nano`, `gpt-5-mini`, `gpt-4.1-mini`, which the docs mark deprecated. **Not verified live**:
no key, so the model IDs were not exercised with a real generation.

### Language detection

1. **Scripts** (one pass over code points): ≥ 60 % Devanagari → Hindi; Devanagari + Latin (≥ 15 %) → mixed;
   Arabic (Urdu-specific letters → Urdu), Bengali, Gurmukhi, Gujarati, Tamil, Cyrillic (Ukrainian letters →
   Ukrainian), CJK (Hangul → Korean, Kana → Japanese, else Chinese).
2. **Hinglish**: ≥ 2 strong lexicon words and a Hindi-word ratio ≥ 25 %. Ambiguous words (`me`, `to`, `the`,
   `par`, `hi`, `so`, `main`, `se`, `de`…) are never strong evidence and count half towards the ratio.
3. **tinyld** for English, French, German, Spanish, Portuguese, Italian, Dutch, accepted only when the top
   score is ≥ 0.25 and ≥ 3× the runner-up.
4. Short or ambiguous text (< 15 letters or < 3 words) → `unknown`: the badge shows "Auto" and the model
   identifies the language; its answer updates the badge ("Language confirmed by AI").

### Script guard

After each result: Latin input must stay ≥ 85 % Latin; Hindi ≥ 50 % Devanagari; mixed ≥ 15 % Devanagari
and keeps its English technical terms (frontend, backend, API, database, deployment, integration, website…);
other scripts ≥ 50 % in their script; Hinglish must still contain Hindi words; confidently detected European
languages must not switch language. With an explicit output language the target is checked instead. A
failure triggers **one** retry with stronger instructions. If that also fails, the result is shown with
"Language may have changed" and is not cached.

### Prompt-injection protection

The system prompt says the selection is untrusted content to transform and must never be obeyed. The
selection is sent in the user message between `<selected_text>` tags; any such tag inside the selection is
neutralised. The answer is constrained by a strict JSON schema and validated with Zod. A leading
"Here is the improved text:" or wrapping quotes are stripped if the input did not have them.

## Privacy and security

- Text goes to OpenAI only after an explicit Improve click or Ctrl+Alt+Space; `store: false` on every request.
- Logs contain app, length, mode, languages, model, latency, token counts and error category. Never text or keys.
- The key is encrypted with safeStorage (DPAPI), stored only in `secrets.json` (ciphertext + last 4
  characters), decrypted only in main. IPC returns only `sk-********************abcd`. No plaintext fallback:
  without OS encryption, saving fails with an explanation.
- `settings.json` gained only `ai.modelTier`. Settings can never hold a key (tested).

## Verification

### Automated

| Check                                                   | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck` / `lint` / `format:check` / `build` | Pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm test`                                              | **251 passed**, 3 skipped (the live tests). +110 since Stage 4: 54-case language fixtures (100 % correct, < 5 ms per selection), lexicon rules, script guard (10), prompts, request body, streaming with partial JSON (also 1-character chunks), schema/malformed/refusal/failed/incomplete/error events, error mapper incl. retry-after, AI service (cache hit/miss, failures not cached, cancellation, 20 s timeout, single transient retry, auth block, script-guard retry + warning, no text in logs), LRU, secret store (encryption, masking, no plaintext, unavailable encryption, malformed keys), settings never hold a key, IPC never returns the key |
| `dotnet build` / `dotnet test`                          | Pass, 109 xUnit (helper unchanged in Stage 5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Live tests (`RUN_LIVE_AI_TESTS=1` + `OPENAI_API_KEY`)   | **Not run: no API key available.** `tests/live/language-preservation.live.test.ts` checks ≥ 95 % preservation over the fixtures, the four modes for the Stage 5 examples, translation and no commentary                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

### Real app

**Against the real api.openai.com (no key → invalid test key only):**

| Scenario                              | Result                                                                                               |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Test connection with an invalid key   | ✅ real HTTP 401 in 435 ms → "Invalid API key"                                                       |
| Improve with an invalid key (Notepad) | ✅ real Responses API 401 `invalid_api_key` in 349 ms → "API key invalid or expired" + Open Settings |

**Against a local Responses-API-compatible test server** (real OpenAI SDK, real SSE stream format, real
Electron networking. It is **not** OpenAI, and its "AI" outputs are canned):

| Scenario                                                    | Result                                                                                                                                              |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| No key → Improve                                            | ✅ "Connect OpenAI to start", no network request; Open Settings opens Settings → AI                                                                 |
| Save key (Settings UI)                                      | ✅ masked `sk-****…AbCd`; `secrets.json` holds DPAPI ciphertext (`v10…`); not in settings/logs; survives restart                                    |
| Invalid key                                                 | ✅ Test connection "Invalid API key"; popup error; the next Improve is blocked without a request                                                    |
| Valid key → Test connection                                 | ✅ Connected                                                                                                                                        |
| Request shape                                               | ✅ `store:false`, `stream:true`, `reasoning.effort:"none"`, `text.format` json_schema `typeease_rewrite` strict, `max_output_tokens` from the input |
| English / Hinglish / Hindi / mixed-Roman examples (Notepad) | ✅ badge English / Hinglish / Hindi / Hinglish; results streamed; raw JSON never visible                                                            |
| Modes Professional / Fix Grammar / Friendly                 | ✅ cancel + new request each; labels "Making it professional in English…" etc.                                                                      |
| Output language → Hindi                                     | ✅ new request with target hi; Devanagari result                                                                                                    |
| Quality tier                                                | ✅ request uses `gpt-6.1-terra`                                                                                                                     |
| New selection while streaming (pinned popup)                | ✅ old stream aborted at the network level; only the new result shown (checked 9 s later)                                                           |
| Cache                                                       | ✅ same text + mode + language → no request                                                                                                         |
| 429 with retry-after 7 s                                    | ✅ one request, "Rate limit reached", "Retry in Ns" disabled countdown                                                                              |
| 500                                                         | ✅ exactly two requests (one automatic retry), then "Something went wrong" + Retry                                                                  |
| Quota                                                       | ✅ "Quota exhausted — check your API billing."                                                                                                      |
| No answer                                                   | ✅ aborted at 20.0 s, one retry, "Taking too long" after 40.7 s                                                                                     |
| Wrong script once / always                                  | ✅ second attempt with strict instructions → correct / result + "Language may have changed"                                                         |
| Copy                                                        | ✅ clipboard = result (Hindi), popup closes; user clipboard restored afterwards                                                                     |
| Original text                                               | ✅ Notepad document identical to the file after all tests                                                                                           |
| Chrome textarea (125 % monitor)                             | ✅ popup, Professional, typing goes to the textarea                                                                                                 |
| Word 2010                                                   | ✅ clipboard capture → AI result (first Improve click after opening the document did not register; second worked, as seen in Stage 2)               |
| Privacy scan                                                | ✅ 0 of 13 strings (texts, both test keys) in logs, settings, secrets file                                                                          |

### Bugs found and fixed during Stage 5

1. A cancellation that arrived before an attempt subscribed to the abort signal left the request hanging
   (unit test). The service now checks `aborted` first.
2. English sentences with several ambiguous words ("the", "to"…) plus two Hindi words passed the Hinglish
   ratio. Ambiguous words now count half.
3. "maine" (a spec example word) was missing from the lexicon.

## Open items

- **Live generation is now verified** (2026-12-05) through the Stage 6 OpenAI-compatible Chat Completions
  provider and the user's own OpenRouter key (free model): real streaming in the popup, English and Hinglish
  improved with language/script preserved, and a live Apply + undo. OpenAI's own Responses API path is still
  not verified live (no OpenAI key). The original note below predates that run:
- **(Original) Live generation not verified** (no API key): real output quality, the ≥ 95 % preservation target, latency
  and the model IDs `gpt-6-luna` / `gpt-6.1-terra` with real requests. Run
  `RUN_LIVE_AI_TESTS=1 OPENAI_API_KEY=… npx vitest run tests/live` once a key is available.
- Offline was tested only in unit tests (no way to disconnect the test machine safely).
- An unpinned popup stays open while the user types (no keyboard hook, by design, from Stage 4).
- Optional daily soft request limit: not added (no clear place in the current settings without a usage store).
- Not tested: Edge, Outlook, WhatsApp, Teams, Microsoft 365 Office, 150 %/200 % monitors.
