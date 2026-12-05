import { describe, expect, it } from "vitest";
import fixtures from "../fixtures/language-cases.json";
import { detectLanguage, warmUpDetector } from "../../src/main/language/detector";
import {
  LEXICON_SIZE,
  latinWords,
  MIN_RATIO,
  MIN_STRONG,
  scoreHinglish,
  STRONG,
  WEAK,
} from "../../src/main/language/hinglish-lexicon";
import { countScripts, dominantScript } from "../../src/main/language/scripts";

interface Case {
  id: string;
  text: string;
  language: string;
  script: string;
  uncertain?: boolean;
}
const cases = fixtures.cases as Case[];

describe("language fixtures", () => {
  it("has at least 40 cases covering every required language group", () => {
    expect(cases.length).toBeGreaterThanOrEqual(40);
    const languages = new Set(cases.map((c) => c.language));
    for (const required of [
      "en",
      "hi",
      "hinglish",
      "mixed",
      "fr",
      "de",
      "es",
      "pt",
      "ar",
      "bn",
      "gu",
      "pa",
      "ta",
      "ru",
      "zh",
      "ja",
      "ko",
      "unknown",
    ]) {
      expect(languages, required).toContain(required);
    }
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s", (_id, c) => {
    const result = detectLanguage(c.text);
    expect(result.language).toBe(c.language);
    expect(result.script).toBe(c.script);
    if (c.uncertain) expect(result.uncertain).toBe(true);
    else expect(result.uncertain).toBe(false);
  });

  it("detects at least 95 % of the fixtures correctly", () => {
    const correct = cases.filter((c) => {
      const r = detectLanguage(c.text);
      return r.language === c.language && r.script === c.script;
    }).length;
    expect(correct / cases.length).toBeGreaterThanOrEqual(0.95);
  });

  it("is fast: under 5 ms per normal selection once warmed up", () => {
    warmUpDetector();
    const texts = cases.map((c) => c.text);
    const started = performance.now();
    const rounds = 10;
    for (let i = 0; i < rounds; i++) for (const text of texts) detectLanguage(text);
    const perCall = (performance.now() - started) / (rounds * texts.length);
    expect(perCall).toBeLessThan(5);
  });

  it("handles a 4,000-character selection quickly", () => {
    warmUpDetector();
    const long = "Please review the quarterly report and send me your comments by Friday. "
      .repeat(55)
      .slice(0, 4000);
    const started = performance.now();
    expect(detectLanguage(long).language).toBe("en");
    expect(performance.now() - started).toBeLessThan(50);
  });
});

describe("script counting", () => {
  it("applies the 60 % Devanagari and mixed rules", () => {
    expect(dominantScript(countScripts("मुझे API की ज़रूरत है"))).toBe("devanagari");
    expect(dominantScript(countScripts("मेरा frontend complete हो गया है"))).toBe("mixed");
    expect(dominantScript(countScripts("Hello world"))).toBe("latin");
    expect(dominantScript(countScripts("123 !!"))).toBe("other");
  });

  it("ignores digits, danda and punctuation", () => {
    const counts = countScripts("१२३ । 123 ... !!");
    expect(counts.total).toBe(0);
  });
});

describe("Hinglish lexicon", () => {
  it("has about 400 words and keeps ambiguous words out of the strong set", () => {
    expect(LEXICON_SIZE).toBeGreaterThanOrEqual(380);
    for (const ambiguous of ["me", "to", "the", "par", "hi", "so", "main", "is", "se", "de", "na"]) {
      expect(STRONG.has(ambiguous), ambiguous).toBe(false);
      expect(WEAK.has(ambiguous), ambiguous).toBe(true);
    }
    for (const strong of [
      "hai",
      "hain",
      "nahi",
      "mujhe",
      "aap",
      "kya",
      "kal",
      "aaj",
      "kar",
      "raha",
      "ho",
      "gaya",
      "thoda",
      "bahut",
      "abhi",
      "maine",
      "mein",
      "aur",
      "lekin",
      "kyunki",
    ]) {
      expect(STRONG.has(strong), strong).toBe(true);
    }
  });

  it("needs two strong matches and a 25 % Hindi-word ratio", () => {
    expect(MIN_STRONG).toBe(2);
    expect(MIN_RATIO).toBe(0.25);
    expect(scoreHinglish(latinWords("Mujhe kal office aane me thoda late ho sakta hai")).isHinglish).toBe(
      true,
    );
    // Only ambiguous words: never Hinglish.
    expect(scoreHinglish(latinWords("So the main point is to go par excellence")).isHinglish).toBe(false);
    // One strong word is not enough.
    expect(scoreHinglish(latinWords("Please call me kal about the release plan")).isHinglish).toBe(false);
    // Two strong words but a low ratio in a long English sentence.
    const diluted =
      "Please review the hai and kal documents before the release meeting with the whole product team tomorrow";
    expect(scoreHinglish(latinWords(diluted)).isHinglish).toBe(false);
  });

  it("gives a confidence score instead of a yes/no only", () => {
    const strong = scoreHinglish(latinWords("Aap kaise ho? Bahut din ho gaye baat nahi hui."));
    const weaker = scoreHinglish(
      latinWords(
        "Sir, maine website ka frontend complete kar diya hai but backend integration abhi pending hai.",
      ),
    );
    expect(strong.confidence).toBeGreaterThan(weaker.confidence);
    expect(weaker.confidence).toBeGreaterThan(0.5);
  });

  it("does not mistake Spanish, Portuguese or French for Hinglish", () => {
    for (const text of [
      "Me gustaría saber si se puede hacer hoy",
      "Se você puder, me ajude na reunião de hoje",
      "Je pense que le projet est par ici",
    ]) {
      expect(detectLanguage(text).language).not.toBe("hinglish");
    }
  });
});
