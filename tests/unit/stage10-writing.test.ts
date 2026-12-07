import { expect, it } from "vitest";
import { ALL_ACTIONS, ToneSchema, LANGUAGE_SCRIPT, type Language } from "../../src/shared/ai/types";
import { buildMessages, buildPrompt, buildAlternativesPrompt, styleInstruction } from "../../src/main/ai/prompts";
import { mockImprove } from "../../src/main/ai/providers/mock-provider";
import { cacheKey } from "../../src/main/ai/cache";
import { checkScript } from "../../src/main/language/script-guard";
import type { GenerateRequest } from "../../src/main/ai/types";

const fixtures: Array<[Language, string]> = [
  ["en", "The API deployment costs 42 USD."],
  ["hi", "मुझे यह काम समझ नहीं आ रहा है।"],
  ["hinglish", "Mujhe kal office aane me thoda late ho sakta hai."],
  ["hinglish", "Sir, maine website ka frontend complete kar diya hai but backend integration abhi pending hai."],
  ["mixed", "आज frontend तैयार है और backend integration बाकी है।"],
  ["fr", "Le déploiement de cette API coûte 42 euros."],
  ["es", "La implementación de esta API cuesta 42 euros."],
  ["ar", "تبلغ تكلفة نشر هذه الواجهة 42 دولارًا."],
];
it.each(ALL_ACTIONS)("preserves language and technical details in mock $label requests", ({id: mode}) => {
  for (const [language, text] of fixtures) {
    const request: GenerateRequest = { mode, text, variation: null, inputLanguage: language,
      inputScript: LANGUAGE_SCRIPT[language], languageConfident: true, outputLanguage: "same" };
    const result = mockImprove(request).text;
    expect(buildPrompt(request)).toMatchObject({target: language, translating: false});
    for (const term of text.match(/42|API|frontend|backend/g) ?? []) expect(result).toContain(term);
    expect(checkScript({input: text, inputLanguage: language, inputScript: request.inputScript,
      explicitTarget: false, target: language, output: result}).ok).toBe(true);
  }
});
it("sends five distinct tone instructions and scopes cached answers to the chosen tone", () => {
  const styles = new Set<string>(), keys = new Set<string>();
  for (const tone of ToneSchema.options) {
    const request: GenerateRequest = {text: "Please check the API.", inputLanguage: "en", inputScript: "latin",
      languageConfident: true, outputLanguage: "same", mode: "change-tone", tone, variation: null};
    const style = styleInstruction(request);
    styles.add(style);
    expect(buildPrompt(request).instructions).toContain(style);
    expect(buildMessages(request).messages[0].content).toContain(style);
    expect(buildAlternativesPrompt(request).system).toContain(style);
    keys.add(cacheKey({...request, provider: "custom", modelId: "test", promptVersion: 1}));
  }
  expect(styles.size).toBe(5);
  expect(keys.size).toBe(5);
});
