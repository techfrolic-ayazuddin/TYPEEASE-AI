/**
 * TypeEase AI - Unicode script counting (pure, fast: one pass over the code points, no regex per char).
 * Used by the local language detector and by the post-generation script guard.
 */
import type { Script } from "../../shared/ai/types";

export interface ScriptCounts {
  latin: number;
  devanagari: number;
  arabic: number;
  bengali: number;
  gurmukhi: number;
  gujarati: number;
  tamil: number;
  cyrillic: number;
  han: number;
  kana: number;
  hangul: number;
  other: number;
  /** All letters counted above. */
  total: number;
}

const LETTER = /\p{L}/u;

export function countScripts(text: string): ScriptCounts {
  const c: ScriptCounts = {
    latin: 0,
    devanagari: 0,
    arabic: 0,
    bengali: 0,
    gurmukhi: 0,
    gujarati: 0,
    tamil: 0,
    cyrillic: 0,
    han: 0,
    kana: 0,
    hangul: 0,
    other: 0,
    total: 0,
  };
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x41) continue; // ASCII digits, spaces, punctuation
    if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a)) c.latin++;
    else if (cp < 0x80) continue;
    else if ((cp >= 0xc0 && cp <= 0x24f && cp !== 0xd7 && cp !== 0xf7) || (cp >= 0x1e00 && cp <= 0x1eff))
      c.latin++;
    else if ((cp >= 0x900 && cp <= 0x97f) || (cp >= 0xa8e0 && cp <= 0xa8ff)) {
      if (cp === 0x964 || cp === 0x965 || (cp >= 0x966 && cp <= 0x96f)) continue; // danda, digits
      c.devanagari++;
    } else if (cp >= 0x980 && cp <= 0x9ff) c.bengali++;
    else if (cp >= 0xa00 && cp <= 0xa7f) c.gurmukhi++;
    else if (cp >= 0xa80 && cp <= 0xaff) c.gujarati++;
    else if (cp >= 0xb80 && cp <= 0xbff) c.tamil++;
    else if (
      (cp >= 0x600 && cp <= 0x6ff) ||
      (cp >= 0x750 && cp <= 0x77f) ||
      (cp >= 0x8a0 && cp <= 0x8ff) ||
      (cp >= 0xfb50 && cp <= 0xfdff) ||
      (cp >= 0xfe70 && cp <= 0xfeff)
    ) {
      // Arabic punctuation and digits are not letters.
      if (
        cp === 0x60c ||
        cp === 0x61b ||
        cp === 0x61f ||
        (cp >= 0x660 && cp <= 0x669) ||
        (cp >= 0x6f0 && cp <= 0x6f9)
      )
        continue;
      c.arabic++;
    } else if (cp >= 0x400 && cp <= 0x4ff) c.cyrillic++;
    else if ((cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf)) c.han++;
    else if (cp >= 0x3040 && cp <= 0x30ff) c.kana++;
    else if (
      (cp >= 0xac00 && cp <= 0xd7af) ||
      (cp >= 0x1100 && cp <= 0x11ff) ||
      (cp >= 0x3130 && cp <= 0x318f)
    )
      c.hangul++;
    else if (LETTER.test(ch)) c.other++;
    else continue;
    c.total++;
  }
  return c;
}

export const ratio = (part: number, counts: ScriptCounts) => (counts.total === 0 ? 0 : part / counts.total);

/**
 * The writing system of a text. ≥ 60 % Devanagari → devanagari; Devanagari mixed with Latin (≥ 15 %
 * Devanagari) → mixed; otherwise the most frequent script.
 */
export function dominantScript(counts: ScriptCounts): Script {
  if (counts.total === 0) return "other";
  const dev = ratio(counts.devanagari, counts);
  if (dev >= 0.6) return "devanagari";
  if (dev >= 0.15 && counts.latin > 0) return "mixed";
  const candidates: Array<[Script, number]> = [
    ["latin", counts.latin],
    ["devanagari", counts.devanagari],
    ["arabic", counts.arabic],
    ["bengali", counts.bengali],
    ["gurmukhi", counts.gurmukhi],
    ["gujarati", counts.gujarati],
    ["tamil", counts.tamil],
    ["cyrillic", counts.cyrillic],
    ["cjk", counts.han + counts.kana + counts.hangul],
    ["other", counts.other],
  ];
  return candidates.reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

/** Share of the letters written in the given script ("mixed" = Devanagari + Latin). */
export function scriptShare(counts: ScriptCounts, script: Script): number {
  switch (script) {
    case "cjk":
      return ratio(counts.han + counts.kana + counts.hangul, counts);
    case "mixed":
      return ratio(counts.devanagari + counts.latin, counts);
    case "other":
      return ratio(counts.other, counts);
    default:
      return ratio(counts[script], counts);
  }
}
