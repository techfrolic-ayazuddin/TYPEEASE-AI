import { describe, expect, it } from "vitest";
import {
  FREQUENT_OUTPUT_LANGUAGES,
  LANGUAGE_CODES,
  OUTPUT_LANGUAGES,
  OutputLanguageSchema,
  resolveOutputLanguage,
} from "../../src/shared/ai/types";
import { popupReducer } from "../../src/shared/popup/state";
import {
  INITIAL_POPUP_STATE,
  POPUP_MAX_HEIGHT,
  PopupActionSchema,
  type PopupState,
} from "../../src/shared/popup/types";
import { buildPrompt } from "../../src/main/ai/prompts";
import { translatePrompt } from "../../src/main/ai/prompts/translate";
import { checkScript } from "../../src/main/language/script-guard";

describe("output language selector data", () => {
  it("lists Same as input, English, Hindi, Hinglish first", () => {
    expect(OUTPUT_LANGUAGES.slice(0, 4).map((o) => o.id)).toEqual(["same", "en", "hi", "hinglish"]);
    expect(OUTPUT_LANGUAGES.slice(0, 4).every((o) => o.group === "frequent")).toBe(true);
    expect(FREQUENT_OUTPUT_LANGUAGES).toEqual(["same", "en", "hi", "hinglish"]);
  });

  it("then every other detector language, alphabetically, with native names", () => {
    const more = OUTPUT_LANGUAGES.slice(4);
    expect(more.every((o) => o.group === "more")).toBe(true);
    const labels = more.map((o) => o.label);
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, "en")));
    expect(OUTPUT_LANGUAGES.find((o) => o.id === "hi")?.native).toBe("हिन्दी");
    expect(OUTPUT_LANGUAGES.find((o) => o.id === "ur")?.native).toBe("اردو");
  });

  it("covers every language the detector identifies (except unknown), each once", () => {
    const ids = OUTPUT_LANGUAGES.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const code of LANGUAGE_CODES.filter((c) => c !== "unknown")) expect(ids).toContain(code);
    for (const id of ids) expect(OutputLanguageSchema.safeParse(id).success).toBe(true);
  });

  it("every target has a translation instruction that names it", () => {
    for (const option of OUTPUT_LANGUAGES.filter((o) => o.id !== "same")) {
      const target = option.id as Exclude<typeof option.id, "same">;
      expect(translatePrompt(target, false), target).toContain("explicitly chose the output language");
    }
    expect(translatePrompt("mixed", false)).toMatch(/Devanagari .* English words in Latin/);
  });
});

describe("language switching: prompts and script guard (regression)", () => {
  const base = { mode: "improve" as const, variation: null, languageConfident: true };

  it("Hinglish + Same as input → Hinglish in Latin script", () => {
    const prompt = buildPrompt({
      ...base,
      text: "Mujhe kal aana hai",
      inputLanguage: "hinglish",
      inputScript: "latin",
      outputLanguage: "same",
    });
    expect(prompt.target).toBe("hinglish");
    expect(prompt.translating).toBe(false);
    expect(
      checkScript({
        input: "Mujhe kal office aane me late ho sakta hai",
        inputLanguage: "hinglish",
        inputScript: "latin",
        target: "hinglish",
        explicitTarget: false,
        output: "मुझे कल ऑफिस आने में देर हो सकती है",
      }).ok,
    ).toBe(false); // Devanagari output for Hinglish input is rejected
  });

  it("Hinglish + English → English", () => {
    expect(resolveOutputLanguage("en", "hinglish")).toBe("en");
    const prompt = buildPrompt({
      ...base,
      text: "Mujhe kal aana hai",
      inputLanguage: "hinglish",
      inputScript: "latin",
      outputLanguage: "en",
    });
    expect(prompt.translating).toBe(true);
    expect(prompt.target).toBe("en");
  });

  it("Hindi + Same as input → Devanagari; romanized output is rejected", () => {
    expect(
      checkScript({
        input: "मुझे कल ऑफिस आने में थोड़ी देर हो सकती है",
        inputLanguage: "hi",
        inputScript: "devanagari",
        target: "hi",
        explicitTarget: false,
        output: "Mujhe kal office aane mein thodi der ho sakti hai",
      }).ok,
    ).toBe(false);
  });

  it("English + Hindi → Hindi (Devanagari) passes, English output fails", () => {
    const guard = (output: string) =>
      checkScript({
        input: "I will be late to the office tomorrow",
        inputLanguage: "en",
        inputScript: "latin",
        target: "hi",
        explicitTarget: true,
        output,
      }).ok;
    expect(guard("मैं कल ऑफिस देर से पहुँचूँगा")).toBe(true);
    expect(guard("I will reach the office late tomorrow")).toBe(false);
  });
});

const visible = (extra: Partial<PopupState> = {}): PopupState => ({
  ...INITIAL_POPUP_STATE,
  visible: true,
  phase: "result",
  original: "original text here",
  output: "improved text",
  ...extra,
});

describe("popup reducer (Stage 8 events)", () => {
  it("cached-result shows the text at once without a loading phase", () => {
    const next = popupReducer(visible({ phase: "loading", output: "" }), {
      type: "cached-result",
      text: "cached",
      warning: null,
    });
    expect(next).toMatchObject({ phase: "result", output: "cached", applyStatus: "idle", copied: false });
  });

  it("alternatives lifecycle", () => {
    let s = popupReducer(visible(), { type: "alternatives-started" });
    expect(s.alternativesStatus).toBe("loading");
    s = popupReducer(s, {
      type: "alternatives-ready",
      alternatives: [
        { id: "variation-1", label: "Alternative 1" },
        { id: "variation-2", label: "Alternative 2" },
      ],
    });
    expect(s.alternatives).toHaveLength(2);
    s = popupReducer(s, { type: "select-alternative", id: "variation-1", text: "alt one", warning: null });
    expect(s).toMatchObject({ selectedAlternative: "variation-1", output: "alt one", variation: null });
    // Choosing a variation chip deselects the alternative.
    s = popupReducer(s, { type: "set-variation", variation: "concise" });
    expect(s).toMatchObject({ selectedAlternative: null, variation: "concise" });
    s = popupReducer(s, { type: "alternatives-reset" });
    expect(s).toMatchObject({ alternatives: [], alternativesStatus: "idle", selectedAlternative: null });
    const failed = popupReducer(visible(), { type: "alternatives-failed", message: "nope" });
    expect(failed).toMatchObject({
      alternativesStatus: "error",
      alternativesError: "nope",
      output: "improved text",
    });
  });

  it("ignores selecting an unknown alternative", () => {
    const s = visible();
    expect(popupReducer(s, { type: "select-alternative", id: "variation-9", text: "x", warning: null })).toBe(
      s,
    );
  });

  it("set-mode clears both the variation and the selected alternative", () => {
    const s = popupReducer(visible({ variation: "simple", selectedAlternative: "variation-1" }), {
      type: "set-mode",
      mode: "grammar",
    });
    expect(s).toMatchObject({ mode: "grammar", variation: null, selectedAlternative: null });
  });

  it("maxCardHeight: default is the popup maximum, and a display cap is never exceeded", () => {
    expect(INITIAL_POPUP_STATE.maxCardHeight).toBe(POPUP_MAX_HEIGHT);
    const open = (maxCardHeight?: number) =>
      popupReducer(INITIAL_POPUP_STATE, {
        type: "open",
        sessionId: 1,
        original: "This is a longer selection",
        inputLanguage: "en",
        inputScript: "latin",
        languageUncertain: false,
        variationsAvailable: true,
        appName: null,
        placement: "below",
        reduceMotion: false,
        maxCardHeight,
      }).maxCardHeight;
    expect(open(300)).toBe(300);
    expect(open(9999)).toBe(POPUP_MAX_HEIGHT);
    expect(open(undefined)).toBe(POPUP_MAX_HEIGHT);
  });
});

describe("popup action schema (Stage 8)", () => {
  it("accepts More variations and alternative selection with bounded ids only", () => {
    expect(PopupActionSchema.safeParse({ type: "more-variations" }).success).toBe(true);
    expect(PopupActionSchema.safeParse({ type: "select-alternative", id: "variation-2" }).success).toBe(true);
    expect(PopupActionSchema.safeParse({ type: "select-alternative", id: null }).success).toBe(true);
    expect(PopupActionSchema.safeParse({ type: "select-alternative", id: "<script>" }).success).toBe(false);
    expect(PopupActionSchema.safeParse({ type: "more-variations", text: "x" }).success).toBe(false);
    expect(PopupActionSchema.safeParse({ type: "set-variation", variation: "professional" }).success).toBe(
      true,
    );
    expect(PopupActionSchema.safeParse({ type: "set-variation", variation: "sarcastic" }).success).toBe(
      false,
    );
  });
});
