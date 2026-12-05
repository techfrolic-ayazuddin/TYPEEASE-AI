import { describe, expect, it } from "vitest";
import {
  ALTERNATIVES_COUNT,
  ALTERNATIVES_SCHEMA,
  buildAlternativesPrompt,
  buildMessages,
  buildPrompt,
  MODE_PROMPTS,
  parseAlternatives,
  styleInstruction,
  VARIATION_PROMPTS,
} from "../../src/main/ai/prompts";
import { AIError } from "../../src/main/ai/errors";
import { buildAlternativesBody } from "../../src/main/ai/providers/openai-provider";
import { buildAlternativesChatBody } from "../../src/main/ai/providers/openai-compatible-provider";
import { MODELS } from "../../src/main/ai/config/models";
import { VARIATIONS, VariationSchema, type Variation } from "../../src/shared/ai/types";
import type { GenerateRequest } from "../../src/main/ai/types";

const req = (extra: Partial<GenerateRequest> = {}): GenerateRequest => ({
  text: "Mujhe kal office aane me thoda late ho sakta hai.",
  mode: "improve",
  variation: null,
  inputLanguage: "hinglish",
  inputScript: "latin",
  languageConfident: true,
  outputLanguage: "same",
  ...extra,
});

describe("variation chips", () => {
  it("offers exactly the six Stage 8 variations in order", () => {
    expect(VARIATIONS.map((v) => v.id)).toEqual([
      "professional",
      "friendly",
      "simple",
      "polite",
      "concise",
      "natural",
    ]);
    expect(VariationSchema.options).toEqual(VARIATIONS.map((v) => v.id));
  });

  it.each(VARIATIONS.map((v) => v.id))("%s: has its own instruction that names it", (variation) => {
    const prompt = VARIATION_PROMPTS[variation];
    expect(prompt).toMatch(new RegExp(`Variation: ${variation}`, "i"));
    expect(prompt).toMatch(/grammar/i); // Every variation is a finished, corrected result.
  });

  it("variation instructions are all different", () => {
    const prompts = Object.values(VARIATION_PROMPTS);
    expect(new Set(prompts).size).toBe(prompts.length);
  });
});

describe("variation prompt construction", () => {
  it("a variation replaces the mode instruction; no variation keeps the mode", () => {
    expect(styleInstruction({ mode: "grammar", variation: null })).toBe(MODE_PROMPTS.grammar);
    expect(styleInstruction({ mode: "grammar", variation: "concise" })).toBe(VARIATION_PROMPTS.concise);
  });

  it.each(VARIATIONS.map((v) => v.id))(
    "%s: Responses + Chat prompts carry the variation AND the language rules",
    (variation: Variation) => {
      const responses = buildPrompt(req({ variation }));
      expect(responses.instructions).toContain(VARIATION_PROMPTS[variation]);
      expect(responses.instructions).not.toContain(MODE_PROMPTS.improve);
      expect(responses.instructions).toMatch(/Hinglish .* must stay Hinglish/);

      const chat = buildMessages(req({ variation }));
      expect(chat.messages[0].content).toContain(VARIATION_PROMPTS[variation]);
      expect(chat.messages[0].content).toMatch(/same language AND script/);
      // The selection is still delimited untrusted content.
      expect(chat.messages[1].content).toContain("<selected_text>");
    },
  );

  it("a variation with an explicit output language translates", () => {
    const prompt = buildPrompt(req({ variation: "polite", outputLanguage: "en" }));
    expect(prompt.translating).toBe(true);
    expect(prompt.target).toBe("en");
    expect(prompt.instructions).toContain("explicitly chose the output language");
  });
});

describe("More variations prompt", () => {
  it("asks for the right number of alternatives as JSON, with mode and language rules", () => {
    const prompt = buildAlternativesPrompt(req({ mode: "professional" }), 2);
    expect(prompt.system).toContain("exactly 2 alternative versions");
    expect(prompt.system).toContain('{"variations":[{"text":"alternative 1"},{"text":"alternative 2"}]}');
    expect(prompt.system).toContain(MODE_PROMPTS.professional);
    expect(prompt.system).toMatch(/Hinglish .* must stay Hinglish/);
    expect(prompt.user).toContain("<selected_text>");
  });

  it("the JSON schema is strict (every property required, no extras)", () => {
    expect(ALTERNATIVES_SCHEMA.required).toEqual(["variations"]);
    expect(ALTERNATIVES_SCHEMA.additionalProperties).toBe(false);
    expect(ALTERNATIVES_SCHEMA.properties.variations.items.additionalProperties).toBe(false);
  });

  it("OpenAI uses Structured Outputs with the alternatives schema and store:false", () => {
    const body = buildAlternativesBody(req(), MODELS.fast, ALTERNATIVES_COUNT);
    expect(body.store).toBe(false);
    expect(body.stream).toBe(true);
    expect(body.text?.format).toMatchObject({
      type: "json_schema",
      name: "typeease_alternatives",
      strict: true,
    });
    expect(body.max_output_tokens).toBeLessThanOrEqual(MODELS.fast.maxOutputTokensCap);
  });

  it("OpenAI-compatible adds JSON mode only where the provider supports it", () => {
    const model = { ...MODELS.fast, id: "m", maxOutputTokensCap: 4096 };
    expect(buildAlternativesChatBody(req(), model, 2, true).response_format).toEqual({ type: "json_object" });
    expect(buildAlternativesChatBody(req(), model, 2, false)).not.toHaveProperty("response_format");
  });
});

describe("parseAlternatives (validation of More variations answers)", () => {
  const two = { variations: [{ text: "First version." }, { text: "Second version." }] };

  it("normalizes a valid answer to id/label/text", () => {
    expect(parseAlternatives(JSON.stringify(two), "input")).toEqual([
      { id: "variation-1", label: "Alternative 1", text: "First version." },
      { id: "variation-2", label: "Alternative 2", text: "Second version." },
    ]);
  });

  it("accepts an already-parsed object (native structured output) and a fenced reply", () => {
    expect(parseAlternatives(two, "input")).toHaveLength(2);
    expect(parseAlternatives("```json\n" + JSON.stringify(two) + "\n```", "input")).toHaveLength(2);
    expect(parseAlternatives("Here you go: " + JSON.stringify(two), "input")).toHaveLength(2);
  });

  it("takes the first two when the model returns more", () => {
    const three = { variations: [...two.variations, { text: "Third." }] };
    expect(parseAlternatives(three, "input").map((a) => a.text)).toEqual([
      "First version.",
      "Second version.",
    ]);
  });

  it("strips commentary and wrapping quotes inside alternatives", () => {
    const answer = {
      variations: [{ text: "Here is the improved text: Hello there." }, { text: '"Hi there."' }],
    };
    expect(parseAlternatives(answer, "hello there").map((a) => a.text)).toEqual([
      "Hello there.",
      "Hi there.",
    ]);
  });

  it.each([
    ["not JSON", "I cannot do that."],
    ["malformed JSON", '{"variations":[{"text":"a"},'],
    ["wrong shape", { alternatives: ["a", "b"] }],
    ["only one alternative", { variations: [{ text: "Only one." }] }],
    ["empty texts", { variations: [{ text: "" }, { text: "  " }] }],
    ["duplicates", { variations: [{ text: "Same text." }, { text: "  same   TEXT. " }] }],
    ["non-string text", { variations: [{ text: 1 }, { text: 2 }] }],
  ])("rejects %s with a bad-response error (never displayed)", (_name, answer) => {
    let error: unknown;
    try {
      parseAlternatives(answer, "input");
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(AIError);
    expect((error as AIError).kind).toBe("bad-response");
  });
});
