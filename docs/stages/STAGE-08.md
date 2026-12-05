# Stage 8: AI variations, comparison and Settings → AI redesign

**Status:** Complete in code; unit-tested (439 Vitest tests); verified in the real desktop app (Notepad, Chrome
textarea, Word 2010) with the deterministic provider. **Live generation with a real provider could not be
verified:** the only provider key available for testing (OpenRouter, in the isolated test profile) is rejected
by OpenRouter (401). See "Live provider status" below.

## Goal

1. Real AI variations: six style chips and "More variations", working with whichever provider and model is
   selected, with lazy generation, a per-session cache, safe cancellation, an improved word-level comparison
   and a better output-language list.
2. A clearer, professional Settings → AI page.

Out of scope (unchanged): SQLite history, onboarding, subscriptions, accounts, backend proxy, auto-update,
the application allow-list.

## Part 1 — Variations

### Variation chips

Professional, Friendly, Simple, Polite, Concise, Natural (`VariationSchema`, `VARIATIONS`). A variation is a
self-contained rewrite of the **original** selection: its instruction (`prompts/variations.ts`) replaces the
writing mode's style line, and also fixes grammar/spelling/punctuation. The language rules are appended
exactly as for modes, so language/script preservation and the script guard are unchanged. Because every
adapter builds its prompt through `buildPrompt` (Responses) or `buildMessages` (Chat, Gemini, Anthropic),
variations work on all 11 providers without touching transport code; every real adapter now reports
`supportsVariations = true`.

### Generation flow

```
chip click ─▶ PopupController (one batched state push)
   ├─ session cache hit (same text hash + prompt version + provider + model + style + output language)
   │     └─▶ "cached-result": shown at once, no request, no loading state
   └─ miss ─▶ loading state at once (result area holds its height) ─▶ wait 150 ms (SWITCH_START_DELAY_MS)
             ─▶ AIService.generate (active provider via AIManager) ─▶ stream ─▶ done ─▶ stored in session cache
```

- **Lazy**: nothing is generated until a chip is clicked. First click = one request; any repeat = zero.
- **Session cache** (`PopupController`): memory only, created per selection session and dropped on a new
  selection or close. Keys include the provider id **and** model id at request time, so switching provider or
  model never reuses a result. (The Stage 5 `AIService` LRU still exists; its key now ignores the mode when a
  variation is set, because the variation replaces the mode's instruction.)
- **Cancellation**: every request has its own AbortController; a new click aborts the previous one and
  `stillCurrent` guards every dispatch, so an old answer can never overwrite a newer one. Switches wait
  150 ms before the request is sent, so rapid clicking sends only the last request (10 clicks within 2 s →
  one request; covered by a test).
- **No flicker**: each user action is applied to the popup state and pushed to the renderer **once**
  (`batch`), so e.g. a language switch never paints the new language label over the old text for a frame;
  the result area keeps its previous height while loading, so the popup does not jump.
- Copy and Apply always use the active result (the selected variation or alternative). Apply still goes
  through the Stage 6 helper flow unchanged.

### More variations

One request returns two alternatives for the current mode + output language, normalized to:

```json
{
  "variations": [
    { "id": "variation-1", "label": "Alternative 1", "text": "…" },
    { "id": "variation-2", "label": "Alternative 2", "text": "…" }
  ]
}
```

| Protocol          | How the JSON is obtained                                                                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| OpenAI Responses  | Structured Outputs: strict `json_schema` (`typeease_alternatives`), `store: false`                                                                                                                                                         |
| OpenAI-compatible | JSON requested in the prompt; `response_format: json_object` where the registry marks `jsonMode` (Qwen, Z.ai, DeepSeek, Groq, Cerebras, Mistral); a model that rejects it (400) is retried once without it. OpenRouter/Custom: prompt only |
| Gemini            | Native structured output: `responseMimeType: application/json` + `responseSchema` (`generateContent`)                                                                                                                                      |
| Anthropic         | Native forced tool call (`submit_alternatives`, `tool_choice`), read from `tool_use.input`                                                                                                                                                 |

Every answer is validated locally (`parseAlternatives`): wrong shape, fewer than two, empty or duplicate
texts → `AIError("bad-response")`, shown inline as "More variations: The AI returned an unusable answer…"
(provider-specific copy for rate limits etc.); malformed data is never displayed and the current result stays.
`AIService.generateAlternatives` adds the same safety net as normal generation: per-provider auth block,
30 s timeout, one retry for temporary failures, and the script guard (one strict retry, then a warning).
Alternatives appear as two extra chips; they reset when the mode or output language changes, and asking
again for the same combination is served from the session cache.

### Show changes (comparison)

`shared/popup/diff.ts` was rewritten: `Intl.Segmenter` word segmentation (Devanagari matras/virama stay
attached, CJK without spaces is split into words, Arabic/Urdu RTL works), punctuation as separate tokens,
whitespace ignored for comparison, case-sensitive (capitalization fixes show), common prefix/suffix trimming,
a Uint16 LCS for the middle (coarse fallback beyond 1,500 tokens), and each changed region shown as removed
words followed by added words. Added words: subtle green background; removed: red + strikethrough; the
baseline is always the original selection. A segmented "Improved text / Show changes" toggle sits above the
result, and a screen-reader summary announces how many words changed.

### Output language selector

"Same as input", English, Hindi, Hinglish first; then every other language the detector identifies
(Hindi + English mixed, Arabic, Bengali, Chinese, Dutch, French, German, Gujarati, Italian, Japanese, Korean,
Portuguese, Punjabi, Russian, Spanish, Tamil, Ukrainian, Urdu) alphabetically with their own names, in a
compact scrollable non-focusing listbox (the popup never takes focus). The selected language is highlighted
and scrolled into view. A change cancels the in-flight request, regenerates with the active provider, and
never shows the old result in between; switching back is served from the session cache.

### Popup size

Width stays 380 px. Max height is 420 px (was 380) and is additionally capped by the display's work area
(`maxCardHeightDip`, `PopupState.maxCardHeight`; positioning also clamps the card). Only the result area
shrinks and scrolls when content would not fit, so the variation list and footer always stay visible.
Per-chip shimmer while generating (static tint under reduced motion).

## Part 2 — Settings → AI redesign

| Section                 | Content                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Default AI provider  | Provider, real connection status, model, **Change provider** (menu of connected providers + "Connect another provider") and **Change model** (opens the drawer at the model selector); "Set up …" when not configured                                                                                                                                                 |
| B. Connected providers  | Only providers with a saved key: initial, name, Default badge, model, status, Make default, Configure; compact hint when none                                                                                                                                                                                                                                         |
| C. Add a provider       | Unconfigured providers grouped as OpenAI-compatible / Native API / Custom; equal-height cards with full (never truncated) descriptions, protocol badge, Free-tier badge, Configure                                                                                                                                                                                    |
| D. Configuration drawer | New `Drawer` primitive (right side, modal, Esc/backdrop close, focus kept inside and restored): only that provider's fields (Custom: display name, HTTPS base URL, model ID, extra headers; Qwen: region buttons that set the matching endpoint), masked key, Save securely / Replace / Remove (with confirmation), Test connection with time, and the model selector |

Model selector: search (all words), All/Free/Paid/Unknown filters with counts, Refresh models + "Updated …",
loading skeletons, error and empty states, manual model ID entry, and per model: name, id, vendor, context,
price (only when the provider reports it), FREE/PAID/UNKNOWN badge, "Available to your key" vs "Suggested
(not verified)", and Selected. The provider's free-tier/rate-limit note is shown; TypeEase never switches to a
paid model. Layout uses container queries, verified at the 900×600 minimum window (no horizontal overflow,
one-column provider grid, drawer fits).

Custom extra headers are stored unencrypted (they are config), so credential-like names (auth, key, token,
secret, cookie, …) and reserved headers are refused; the API key field remains the only place for secrets.

## Bugs found and fixed during Stage 8

- **OpenRouter Test connection reported any key as "Connected".** OpenRouter's `GET /models` is public
  (200 even for a bogus key — verified with no key and with a fake key; every other provider's model list
  returns 401/403). The registry now has `keyCheckPath`; for OpenRouter, Test connection first calls the
  authenticated, token-free `GET /key`. This also explains the earlier "key connected but invalid" report.
- Popup actions pushed intermediate states (old text with the new language label could flash) → batched.
- Loading skeleton taller than a short result made the popup jump on chip switches → height held while loading.
- Diff: missing space before struck words and highlight boxes including trailing spaces → fixed in `DiffView`.

## Verification

### Automated

`npm run typecheck`, `lint`, `format:check`, `build`: pass. `npm test`: **439 passed + 3 skipped** (was 319).
New/extended: `variations.test.ts`, `provider-alternatives.test.ts` (all four protocols), `diff.test.ts`
(English, Hindi, Hinglish, mixed, RTL, CJK, punctuation, newlines, long text, invariant), `popup-stage8.test.ts`
(language list, script-guard regressions, reducer, action schema), `popup-controller.test.ts` (lazy + cached
chips, provider/model-scoped keys, 10 clicks in 2 s, stale-response suppression, Copy/Apply of variations and
alternatives, More-variations errors, language switching without flash, session scope, work-area cap),
`ai-service.test.ts` (alternatives: guard, per-provider auth block, timeout, cancellation),
`ai-manager.test.ts` (variations and alternatives routed to OpenRouter/OpenAI/Gemini/Anthropic with each
provider's own key, no key reuse across providers, custom headers, Qwen regions, OpenRouter key check),
`ai-settings.test.ts` (view model + static render of the Settings parts). `dotnet build`/`dotnet test`: pass,
129 (native helper unchanged).

### Real desktop app (isolated test profile)

| Check                                                                  | Notepad      | Chrome textarea | Word 2010              |
| ---------------------------------------------------------------------- | ------------ | --------------- | ---------------------- |
| Improve → result                                                       | ✅           | ✅              | ✅                     |
| Six chips, distinct results (real mouse)                               | ✅           | Polite ✅       | Friendly ✅            |
| Cached re-click instant, no request                                    | ✅           | —               | —                      |
| More variations → 2 alternatives → select                              | ✅           | —               | —                      |
| Show changes (English / Hindi / Hinglish)                              | ✅ / ✅ / ✅ | —               | —                      |
| Language switch: skeleton, no stale text, height steady; back = cached | ✅           | —               | —                      |
| Copy = selected variation                                              | ✅           | —               | —                      |
| Apply selected variation, Ctrl+Z restores                              | ✅           | ✅              | ✅ (2 paragraphs kept) |

These runs used the deterministic mock provider (`TYPEEASE_AI_PROVIDER=mock`), which exercises the same popup,
cache, cancellation and Apply code. Settings → AI was verified with the real (OpenRouter) profile, including
the minimum window size and the configuration drawer.

### Live provider status (honest)

- **OpenRouter:** the key in the isolated test profile is now rejected by OpenRouter (`GET /key` → 401). The
  popup correctly shows "Update your OpenRouter API key", and Test connection now says "Invalid key" (before
  the fix it said "Connected"). Live model discovery works (public catalog: 460 models, 16 free). **Live
  variation / More-variations generation was not verified.**
- OpenAI, Gemini, Anthropic, Qwen, Z.ai, DeepSeek, Groq, Cerebras, Mistral, Custom: unit-tested with mocked
  HTTP only (no keys).

## Known issues / limitations

- **Word paragraph mark (pre-existing Stage 2/6):** in Word 2010, dragging past the end of a paragraph
  selects its paragraph mark, but Word's own copy omits it, so the clipboard capture cannot see it and Apply
  merges that paragraph with the next one (Ctrl+Z restores it). Selections within a paragraph are fine. The
  fix belongs in the native helper (detect a selected trailing paragraph mark during verification) — proposed
  as a follow-up.
- Live generation for variations/alternatives needs a valid provider key (see above).
- During testing, the user's own running TypeEase instance shows an Improve button at the same spot as the
  test instance; test drivers now verify the window under the cursor before clicking.
