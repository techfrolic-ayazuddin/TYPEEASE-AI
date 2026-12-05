import { describe, expect, it } from "vitest";
import { checkScript, type GuardInput } from "../../src/main/language/script-guard";
import { detectLanguage } from "../../src/main/language/detector";

function guard(input: string, output: string, outputLanguage: GuardInput["target"] | "same" = "same") {
  const detection = detectLanguage(input);
  const explicit = outputLanguage !== "same";
  return checkScript({
    input,
    inputLanguage: detection.language,
    inputScript: detection.script,
    target: explicit ? outputLanguage : detection.language,
    explicitTarget: explicit,
    output,
  });
}

const EN = "I am not understand this task please explain me again.";
const HINGLISH = "Mujhe kal office aane me thoda late ho sakta hai.";
const HINDI = "मुझे यह काम समझ नहीं आ रहा है।";
const MIXED = "मैंने website का frontend complete कर दिया है लेकिन backend integration अभी pending है।";

describe("script guard", () => {
  it("accepts outputs in the same language and script", () => {
    expect(guard(EN, "I don't fully understand this task. Could you please explain it to me again?").ok).toBe(
      true,
    );
    expect(guard(HINGLISH, "Mujhe kal office aane mein thodi der ho sakti hai.").ok).toBe(true);
    expect(guard(HINDI, "मुझे यह काम पूरी तरह समझ नहीं आ रहा है।").ok).toBe(true);
    expect(
      guard(MIXED, "मैंने website का frontend पूरा कर दिया है, लेकिन backend integration अभी pending है।").ok,
    ).toBe(true);
  });

  it("rejects English input turned into Devanagari", () => {
    const result = guard(EN, "मुझे यह काम पूरी तरह समझ नहीं आया।");
    expect(result).toMatchObject({ ok: false, reason: "script-changed", expectedScript: "latin" });
  });

  it("rejects Romanized Hinglish turned into Devanagari", () => {
    expect(guard(HINGLISH, "मुझे कल ऑफिस आने में थोड़ी देर हो सकती है।")).toMatchObject({
      ok: false,
      reason: "script-changed",
    });
  });

  it("rejects Hinglish turned into formal English", () => {
    expect(guard(HINGLISH, "I might be a little late to the office tomorrow.")).toMatchObject({
      ok: false,
      reason: "language-changed",
    });
  });

  it("rejects Devanagari Hindi romanized or translated", () => {
    expect(guard(HINDI, "Mujhe yeh kaam samajh nahi aa raha hai.")).toMatchObject({
      ok: false,
      reason: "script-changed",
    });
    expect(guard(HINDI, "I don't understand this work.")).toMatchObject({
      ok: false,
      reason: "script-changed",
    });
  });

  it("rejects mixed text that lost its English technical terms", () => {
    const transliterated = "मैंने वेबसाइट का फ्रंटएंड पूरा कर दिया है लेकिन बैकएंड इंटीग्रेशन अभी बाकी है।";
    expect(guard(MIXED, transliterated)).toMatchObject({ ok: false });
    expect(
      guard(MIXED, "I completed the website frontend but the backend integration is pending."),
    ).toMatchObject({
      ok: false,
      reason: "script-changed",
    });
  });

  it("rejects a French text translated into English", () => {
    const fr = "Nous avons terminé le rapport et nous l'enverrons demain matin.";
    expect(guard(fr, "We have finished the report and will send it tomorrow morning.")).toMatchObject({
      ok: false,
      reason: "language-changed",
    });
    expect(guard(fr, "Nous avons terminé le rapport et nous vous l'enverrons demain matin.").ok).toBe(true);
  });

  it("keeps other scripts in their script", () => {
    expect(guard("آپ کیسے ہیں؟ بہت دن ہو گئے۔", "How are you? It has been many days.").ok).toBe(false);
    expect(guard("আমি আজ অফিসে একটু দেরিতে আসব।", "আমি আজ অফিসে একটু দেরি করে আসব।").ok).toBe(true);
    expect(guard("Спасибо большое за вашу помощь.", "Большое спасибо за вашу помощь!").ok).toBe(true);
  });

  it("checks the explicitly chosen output language instead of the input", () => {
    expect(guard(EN, "मुझे यह काम पूरी तरह समझ नहीं आया। क्या आप इसे फिर से समझा सकते हैं?", "hi").ok).toBe(true);
    expect(
      guard(
        EN,
        "Mujhe yeh task poori tarah samajh nahi aaya. Kya aap ise phir se samjha sakte hain?",
        "hinglish",
      ).ok,
    ).toBe(true);
    expect(
      guard(EN, "I don't understand this task at all, please explain it again.", "hinglish"),
    ).toMatchObject({
      ok: false,
      reason: "language-changed",
    });
    expect(guard(HINGLISH, "I might be a little late to the office tomorrow.", "en").ok).toBe(true);
    expect(guard(HINGLISH, "I might be a little late to the office tomorrow.", "hi").ok).toBe(false);
  });

  it("does not judge very short outputs", () => {
    expect(guard(EN, "Ok.").ok).toBe(true);
  });
});
