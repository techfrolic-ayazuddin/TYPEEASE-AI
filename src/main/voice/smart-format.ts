import { compareMorningClock } from "../language/voice-clock";
import { estimateTokens, MODELS } from "../ai/config/models";
import type { Settings } from "../../shared/settings/settings";

export const voiceWritingLimit = 12000;

export function writingCap(id: string) {
  return id === "openai" ? Math.min(...Object.values(MODELS).map((m) => m.maxOutputTokensCap)) : 4096;
}
export function fitsVoiceBudget(text: string, output: string, cap = 4096) {
  const conversion = !["preserve", "same", "en", "hinglish"].includes(output);
  return text.length <= voiceWritingLimit && estimateTokens(text) * (conversion ? 2 : 1.25) + 200 <= cap;
}

export const vocabulary = [
  "TypeEase AI",
  "TechFrolic",
  "GeeksforGeeks",
  "GitHub",
  "GitLab",
  "OpenAI",
  "OpenRouter",
  "Groq",
  "Grok",
  "Next.js",
  "JavaScript",
  "TypeScript",
  "Tailwind CSS",
  "WordPress",
  "Quickbase",
  "Figma",
  "Supabase",
  "Netlify",
  "UI/UX",
  "REST API",
  "API",
  "HTML",
  "CSS",
];

export function termPattern(terms: string[]) {
  const choices = terms
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^$()|[\]\\]/g, "\\$&"));
  return new RegExp(
    "(?<![\\p{L}\\p{M}\\p{N}_])(?:" + choices.join("|") + ")(?![\\p{L}\\p{M}\\p{N}_])",
    "giu",
  );
}

const literal =
  /\x60[^\x60]+\x60|https?:\/\/[^\s<>]+|(?<![\w.+-])[\w.+-]+@[\w.-]+|(?:[a-z]:\\|\/)[^\s]+|(?<![\w-])[\w-]+(?:\.[\w-]+)+|(?<!\w)\w+_\w+|["“][^"”]+["”]/giu;
export function prepareSpeech(source: string, style: Settings["writingStyle"], styled: boolean) {
  const dictionary = style.enabled ? style.dictionary.filter((t) => termPattern([t]).test(source)) : [];
  // React and Bootstrap are also ordinary verbs. Avoid recasing ambiguous prose.
  const names = new Map([...vocabulary, ...dictionary].map((t) => [t.toLowerCase(), t]));
  const words = termPattern([...names.values()]);
  const pattern = new RegExp("(" + literal.source + ")|" + words.source, "giu");
  const text = styled ? source.replace(pattern, (match) => names.get(match.toLowerCase()) ?? match) : source;
  return { text, writingStyle: { ...style, dictionary } };
}

const sensitive = termPattern([
  "not",
  "don't",
  "can't",
  "cannot",
  "won't",
  "isn't",
  "haven't",
  "never",
  "no",
  "might",
  "maybe",
  "probably",
  "possibly",
  "if",
  "unless",
  "may",
  "could",
  "I think",
  "shayad",
  "nahi",
  "nahin",
  "agar",
  "नहीं",
  "मत",
  "शायद",
  "अगर",
  "यदि",
  "संभव",
  "कल",
  "today",
  "tomorrow",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
]);
const amounts = /[₹$€£]?\s*\p{N}+(?:[.,:/-]\p{N}+)*(?:\s*(?:kg|km|cm|mm|ms|USD|INR|PM|AM)\b|%)?/giu;

export function validateSpeech(
  source: string,
  result: string,
  style: Settings["writingStyle"],
  same: boolean,
  spokenCommands = false,
  englishTarget = false,
) {
  const clock = englishTarget && !same ? compareMorningClock(source, result) : undefined;
  if (clock === null) return false;
  if (clock) {
    source = clock.source;
    result = clock.output;
  }
  if (result.length > voiceWritingLimit || (source.length > 400 && result.length < source.length * 0.45))
    return false;
  if (same && source === result && result.trim()) return true;
  if (same && source.length > 400) {
    const tokens = (s: string) => s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
    const tail = tokens(source).slice(-12);
    const end = new Set(tokens(result).slice(-36));
    if (tail.length && tail.filter((word) => end.has(word)).length < Math.ceil(tail.length / 4)) return false;
    const paragraphs = result
      .split(/\n\s*\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 80);
    if (
      paragraphs.some(
        (line, i) => paragraphs.indexOf(line) !== i && source.indexOf(line) === source.lastIndexOf(line),
      )
    )
      return false;
  }
  if (
    style.enabled &&
    style.dictionary.some((t) => !termPattern([t]).test(source) && termPattern([t]).test(result))
  )
    return false;
  const required = termPattern([
    ...vocabulary,
    "React",
    "Bootstrap",
    ...(style.enabled ? style.dictionary : []),
  ]);
  for (const pattern of [literal, required, amounts, ...(same ? [sensitive] : [])]) {
    const parts = (s: string) =>
      (s.match(pattern) ?? []).map((t) =>
        pattern === sensitive ? t.toLowerCase() : t.trim().replace(/[.,!?।]+$/u, ""),
      );
    // Only discard a weekday immediately superseded by an explicit correction.
    const before = parts(
      pattern === sensitive
        ? source.replace(
            /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+(?:sorry,?\s+i mean|मेरा मतलब|mera matlab)\s+(?=(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b(?!\s+(?:or|ya|या)\s))/i,
            "",
          )
        : source,
    );
    const after = parts(result);
    if (pattern === sensitive) {
      const unchanged = parts(source);
      if (unchanged.length === after.length && unchanged.every((v, i) => v === after[i])) continue;
      const corrected = parts(source.replace(
        /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),\s+sorry,\s+(?=(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)[.!?]?$)/i,
        "",
      ));
      if (corrected.length === after.length && corrected.every((v, i) => v === after[i])) continue;
    }
    // A short "Tuesday sorry Wednesday" is ambiguous in running speech.
    // Accept the replacement only immediately before a spoken sentence break.
    if (spokenCommands && pattern === sensitive && before.length === after.length + 1) {
      const corrected = source.replace(
        /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+sorry,?\s+(?=(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+full stop\b)/i,
        "",
      );
      const expected = parts(corrected);
      if (expected.length === after.length && expected.every((v, i) => v === after[i])) continue;
    }
    if (
      pattern === amounts &&
      !before.length &&
      /^\s*1[.)] /m.test(result) &&
      /first|पहला|numbered list/i.test(source) &&
      after.every((v, i) => v === String(i + 1))
    )
      continue;
    if (before.length !== after.length || before.some((v, i) => v !== after[i])) return false;
  }
  return true;
}
