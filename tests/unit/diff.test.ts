import { describe, expect, it } from "vitest";
import { diffStats, diffWords, MAX_DIFF_TOKENS, tokenize, type DiffPart } from "../../src/shared/popup/diff";

const revisedOf = (parts: DiffPart[]) =>
  parts
    .filter((p) => p.type !== "removed")
    .map((p) => p.text)
    .join("");
const removed = (parts: DiffPart[]) => parts.filter((p) => p.type === "removed").map((p) => p.text.trim());
const added = (parts: DiffPart[]) => parts.filter((p) => p.type === "added").map((p) => p.text.trim());

describe("tokenize (Intl.Segmenter where available)", () => {
  it("has Intl.Segmenter in this runtime (Electron and Node both ship ICU)", () => {
    expect(typeof Intl.Segmenter).toBe("function");
  });

  it("keeps whitespace on the preceding token and reproduces the text exactly", () => {
    for (const text of ["a  b", "Hello,\nworld!  ", "  leading", "मुझे   कल", "", "x"]) {
      expect(tokenize(text).join("")).toBe(text);
    }
  });

  it("separates punctuation from words, keeps contractions whole", () => {
    expect(tokenize("Don't stop.")).toEqual(["Don't ", "stop", "."]);
  });

  it("keeps Devanagari words whole (matras and virama stay attached)", () => {
    expect(tokenize("मुझे कल ऑफिस")).toEqual(["मुझे ", "कल ", "ऑफिस"]);
    expect(tokenize("क्या आप")).toEqual(["क्या ", "आप"]);
  });

  it("splits CJK text without spaces into several words", () => {
    expect(tokenize("我今天很忙").length).toBeGreaterThan(1);
  });
});

describe("diffWords", () => {
  it("English: replacement regions read as removed-then-added", () => {
    const parts = diffWords("I am not understand this task.", "I do not understand this task.");
    expect(removed(parts)).toEqual(["am"]);
    expect(added(parts)).toEqual(["do"]);
    expect(revisedOf(parts)).toBe("I do not understand this task.");
  });

  it("shows capitalization fixes (case-sensitive)", () => {
    const parts = diffWords("i will come tomorrow", "I will come tomorrow");
    expect(removed(parts)).toEqual(["i"]);
    expect(added(parts)).toEqual(["I"]);
  });

  it("punctuation-only changes are isolated", () => {
    const parts = diffWords("Please send the file", "Please send the file.");
    expect(added(parts)).toEqual(["."]);
    expect(removed(parts)).toEqual([]);
    const swapped = diffWords("Is it done.", "Is it done?");
    expect(removed(swapped)).toEqual(["."]);
    expect(added(swapped)).toEqual(["?"]);
  });

  it("Hindi (Devanagari): word-level changes without breaking matras", () => {
    const parts = diffWords("मुझे थोड़ा लेट हो सकता है", "मुझे थोड़ी देर हो सकती है");
    expect(parts[0]).toEqual({ type: "same", text: "मुझे " });
    expect(removed(parts).join(" ")).toContain("थोड़ा");
    expect(added(parts).join(" ")).toContain("थोड़ी");
    expect(revisedOf(parts)).toBe("मुझे थोड़ी देर हो सकती है");
  });

  it("Hinglish (Roman)", () => {
    const parts = diffWords(
      "Mujhe kal office aane me late ho sakta hai",
      "Mujhe kal office aane mein late ho sakta hai.",
    );
    expect(removed(parts)).toEqual(["me"]);
    expect(added(parts)).toEqual(["mein", "."]);
  });

  it("mixed Hindi-English keeps English technical terms as unchanged words", () => {
    const parts = diffWords(
      "कल की meeting में हम frontend और backend deployment discuss करेंगे",
      "कल की meeting में हम frontend और backend deployment पर चर्चा करेंगे",
    );
    const same = parts
      .filter((p) => p.type === "same")
      .map((p) => p.text)
      .join("");
    for (const word of ["meeting", "frontend", "backend", "deployment"]) expect(same).toContain(word);
    expect(removed(parts)).toEqual(["discuss"]);
    expect(added(parts)).toEqual(["पर चर्चा"]);
  });

  it("RTL (Arabic/Urdu) text diffs by word", () => {
    const parts = diffWords("مرحبا بك في البيت", "مرحبا بكم في البيت");
    expect(removed(parts)).toEqual(["بك"]);
    expect(added(parts)).toEqual(["بكم"]);
    expect(revisedOf(parts)).toBe("مرحبا بكم في البيت");
  });

  it("newlines: re-wrapping is not a change, the revised layout is kept", () => {
    const parts = diffWords("Hello team\nSee you", "Hello team\nSee you");
    expect(parts.every((p) => p.type === "same")).toBe(true);
    const changed = diffWords("Line one\nline two", "Line one\nLine two");
    expect(revisedOf(changed)).toBe("Line one\nLine two");
    expect(removed(changed)).toEqual(["line"]);
  });

  it("a removed word before a replacement does not keep its line break", () => {
    const parts = diffWords("Hello world\nBye", "Hello there\nBye");
    expect(parts.find((p) => p.type === "removed")?.text).toBe("world");
  });

  it("long paragraphs: exact diff below the limit, coarse beyond it, always responsive", () => {
    const words = Array.from({ length: 700 }, (_, i) => `word${i}`);
    const original = words.join(" ");
    const revised = words.map((w, i) => (i % 97 === 0 ? w.toUpperCase() : w)).join(" ");
    const started = Date.now();
    const parts = diffWords(original, revised);
    expect(Date.now() - started).toBeLessThan(1500);
    expect(revisedOf(parts)).toBe(revised);
    expect(removed(parts).length).toBe(Math.ceil(700 / 97));

    const huge = Array.from({ length: MAX_DIFF_TOKENS + 10 }, (_, i) => `a${i}`).join(" ");
    const hugeRevised = Array.from({ length: MAX_DIFF_TOKENS + 10 }, (_, i) => `b${i}`).join(" ");
    const coarse = diffWords(huge, hugeRevised);
    expect(coarse.map((p) => p.type)).toEqual(["removed", "added"]);
  });

  it("identical, empty and fully new texts", () => {
    expect(diffWords("same text", "same text").every((p) => p.type === "same")).toBe(true);
    expect(diffWords("", "new")).toEqual([{ type: "added", text: "new" }]);
    expect(diffWords("old", "")).toEqual([{ type: "removed", text: "old" }]);
  });

  it("invariant over many samples: same + added reproduces the revised text exactly", () => {
    const samples: Array<[string, string]> = [
      [
        "I am not understand this task please explain me again.",
        "I don't fully understand this task. Could you please explain it to me again?",
      ],
      ["मुझे कल ऑफिस आने में थोड़ी देर हो सकती है", "मुझे कल ऑफिस पहुँचने में थोड़ी देर हो सकती है।"],
      [
        "Mujhe kal office aane me thoda late ho sakta hai",
        "Kal office aane mein mujhe thodi der ho sakti hai.",
      ],
      ["a b c d", "d c b a"],
      ["  spaced  out  ", "spaced out"],
    ];
    for (const [a, b] of samples) expect(revisedOf(diffWords(a, b))).toBe(b);
  });

  it("diffStats counts changed words for the screen-reader summary", () => {
    expect(diffStats(diffWords("I am not understand", "I do not understand"))).toEqual({
      added: 1,
      removed: 1,
    });
  });
});
