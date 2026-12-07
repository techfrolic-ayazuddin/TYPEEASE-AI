/**
 * TypeEase AI - Deterministic data for MockAIProvider (Stage 4). No AI involved.
 * Curated examples make demos realistic; everything else goes through simple rule-based transforms.
 */
import type { Language, Tone, Variation, WritingMode } from "../../../shared/ai/types";

type Style = WritingMode | Variation | Tone;

export interface CuratedExample {
  language: Language;
  /** Outputs per style in the input language. */
  outputs: Partial<Record<Style, string>>;
  /** Improved text in other languages (mock translations). */
  translations: Partial<Record<Language, string>>;
}

/** Key: lower-case text with punctuation and extra spaces removed. */
export function curatedKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const CURATED: Record<string, CuratedExample> = {
  [curatedKey("I am not understand this task please explain me again.")]: {
    language: "en",
    outputs: {
      simplify: "Please explain this task again. I don't understand it.",
      shorten: "I don't follow this task. Please explain it again.",
      rewrite: "Could you go over this task again? I'm having trouble understanding it.",
      expand: "I still don't fully understand what this task involves. Could you explain it to me again?",
      confident: "I need another explanation of this task so I can understand it.",
      apologetic: "Sorry, I haven't understood this task. Could you explain it again?",
      persuasive: "Another explanation would help me understand this task. Could we go over it again?",
      improve: "I don't fully understand this task. Could you please explain it to me again?",
      grammar: "I don't understand this task. Please explain it to me again.",
      professional: "I do not fully understand this task. Could you please explain it to me once more?",
      friendly: "I'm not quite getting this task. Could you explain it to me again? Thanks!",
      simple: "I don't understand this task. Please explain it again.",
      polite: "Sorry, I don't fully understand this task. Would you mind explaining it to me again?",
      concise: "Could you explain this task again? I don't understand it.",
      natural: "I'm not really following this task. Can you walk me through it again?",
    },
    translations: {
      hi: "मुझे यह काम पूरी तरह समझ नहीं आया। क्या आप इसे मुझे फिर से समझा सकते हैं?",
      hinglish: "Mujhe yeh task poori tarah samajh nahi aaya. Kya aap ise mujhe phir se samjha sakte hain?",
    },
  },
  [curatedKey("Mujhe kal office aane me thoda late ho sakta hai.")]: {
    language: "hinglish",
    outputs: {
      simplify: "Kal office aane mein thodi der ho sakti hai.",
      shorten: "Kal office shayad thoda late aaun.",
      rewrite: "Shayad main kal office thoda late pahunchun.",
      expand: "Kal jab main office aaun, toh ho sakta hai ki pahunchne mein thodi der ho.",
      confident: "Kal office pahunchne mein thodi der ho sakti hai.",
      apologetic: "Maaf kijiye, shayad main kal office thoda late pahunchun.",
      persuasive: "Kripya dhyan rakhein ki main kal office thoda late pahunch sakta hoon.",
      improve: "Mujhe kal office aane mein thodi der ho sakti hai.",
      grammar: "Mujhe kal office aane mein thoda late ho sakta hai.",
      professional: "Kal office aane mein mujhe thodi der ho sakti hai. Kripya dhyan dein.",
      friendly: "Kal office aane mein thodi der ho sakti hai, bas pehle se bata diya!",
      simple: "Kal office aane mein thodi der hogi.",
      polite: "Maaf kijiye, kal office aane mein mujhe thodi der ho sakti hai.",
      concise: "Kal office shayad der se pahunchun.",
      natural: "Kal office pahunchne mein thodi der ho jayegi.",
    },
    translations: {
      en: "I might be a little late to the office tomorrow.",
      hi: "मुझे कल ऑफिस आने में थोड़ी देर हो सकती है।",
    },
  },
  [curatedKey("मुझे कल ऑफिस आने में थोड़ा लेट हो सकता है")]: {
    language: "hi",
    outputs: {
      simplify: "कल मैं शायद ऑफिस थोड़ी देर से आऊँ।",
      shorten: "कल ऑफिस में थोड़ी देर हो सकती है।",
      rewrite: "हो सकता है कि कल मैं ऑफिस थोड़ी देर से पहुँचूँ।",
      expand: "कल जब मैं ऑफिस आऊँ, तो मुझे वहाँ पहुँचने में थोड़ी देर हो सकती है।",
      confident: "कल ऑफिस पहुँचने में मुझे थोड़ी देर हो सकती है।",
      apologetic: "माफ़ कीजिए, शायद कल मुझे ऑफिस आने में थोड़ी देर हो।",
      persuasive: "कृपया ध्यान रखें कि मैं कल ऑफिस थोड़ी देर से पहुँच सकता हूँ।",
      improve: "मुझे कल ऑफिस आने में थोड़ी देर हो सकती है।",
      grammar: "मुझे कल ऑफिस आने में थोड़ा लेट हो सकता है।",
      professional: "कल ऑफिस आने में मुझे थोड़ी देर हो सकती है। कृपया ध्यान दें।",
      friendly: "कल ऑफिस आने में थोड़ी देर हो सकती है, बस पहले से बता दिया!",
      simple: "कल ऑफिस आने में थोड़ी देर होगी।",
      polite: "क्षमा करें, कल ऑफिस आने में मुझे थोड़ी देर हो सकती है।",
      concise: "कल शायद ऑफिस देर से पहुँचूँ।",
      natural: "कल ऑफिस पहुँचने में थोड़ी देर हो जाएगी।",
    },
    translations: {
      en: "I might be a little late to the office tomorrow.",
      hinglish: "Mujhe kal office aane mein thodi der ho sakti hai.",
    },
  },
  [curatedKey("TypeEase sample: this sentence need some improvement for testing.")]: {
    language: "en",
    outputs: {
      improve: "TypeEase sample: this sentence needs some improvement for testing.",
      grammar: "TypeEase sample: this sentence needs some improvement for testing.",
      professional: "TypeEase sample: this sentence requires some refinement for testing purposes.",
      friendly: "TypeEase sample: this sentence could use a little polish for testing!",
      simple: "TypeEase sample: this sentence needs some work for testing.",
      polite: "TypeEase sample: this sentence would benefit from some improvement for testing.",
      concise: "TypeEase sample: this sentence needs improving for testing.",
      natural: "TypeEase sample: this sentence needs a bit of work before testing.",
    },
    translations: {
      hi: "TypeEase नमूना: इस वाक्य को परीक्षण के लिए थोड़े सुधार की ज़रूरत है।",
      hinglish: "TypeEase sample: is sentence ko testing ke liye thode sudhaar ki zaroorat hai.",
    },
  },
};

export type Rule = [RegExp, string];

/** Common English corrections (applied in every mode). */
export const EN_FIXES: Rule[] = [
  [/\bi\b/g, "I"],
  [/\bim\b/gi, "I'm"],
  [/\bive\b/gi, "I've"],
  [/\bdont\b/gi, "don't"],
  [/\bcant\b/gi, "can't"],
  [/\bwont\b/gi, "won't"],
  [/\bdoesnt\b/gi, "doesn't"],
  [/\bdidnt\b/gi, "didn't"],
  [/\bisnt\b/gi, "isn't"],
  [/\bu\b/gi, "you"],
  [/\bur\b/gi, "your"],
  [/\b(pls|plz)\b/gi, "please"],
  [/\bthx\b/gi, "thanks"],
  [/\bam not understand\b/gi, "don't understand"],
  [/\bexplain me\b/gi, "explain to me"],
  [/\bhe go\b/gi, "he goes"],
  [/\bshe go\b/gi, "she goes"],
  [/\bthis (\w+) need\b/gi, "this $1 needs"],
];

export const EN_PROFESSIONAL: Rule[] = [
  [/\bcan't\b/gi, "cannot"],
  [/\bdon't\b/gi, "do not"],
  [/\bwon't\b/gi, "will not"],
  [/\bI'm\b/g, "I am"],
  [/\b(hi|hey)\b/gi, "Hello"],
  [/\bthanks\b/gi, "Thank you"],
  [/\basap\b/gi, "as soon as possible"],
  [/\bgonna\b/gi, "going to"],
  [/\bwanna\b/gi, "want to"],
  [/\bget back to you\b/gi, "follow up with you"],
];

export const EN_FRIENDLY: Rule[] = [
  [/\bdo not\b/gi, "don't"],
  [/\bcannot\b/gi, "can't"],
  [/\bI am\b/g, "I'm"],
  [/\bHello\b/g, "Hi"],
];

export const EN_SIMPLE: Rule[] = [
  [/\butilize\b/gi, "use"],
  [/\bapproximately\b/gi, "about"],
  [/\bassist\b/gi, "help"],
  [/\bcommence\b/gi, "start"],
  [/\btherefore\b/gi, "so"],
  [/\bin order to\b/gi, "to"],
];

export const EN_CONCISE: Rule[] = [
  [/\b(really|very|just|actually|basically|quite|simply|kind of|sort of)\s+/gi, ""],
  [/\bin order to\b/gi, "to"],
  [/\bI think that\s+/gi, ""],
  [/\bat this point in time\b/gi, "now"],
];

export const EN_NATURAL: Rule[] = [
  [/\bdo not\b/gi, "don't"],
  [/\bI am\b/g, "I'm"],
  [/\bit is\b/gi, "it's"],
  [/\bcannot\b/gi, "can't"],
  [/\bwill not\b/gi, "won't"],
];

/** Common Hinglish spelling/grammar normalisations. */
export const HINGLISH_FIXES: Rule[] = [
  [/\bme\b/gi, "mein"],
  [/\bmai\b/gi, "main"],
  [/\bthoda late\b/gi, "thodi der"],
  [/\bho sakta hai\b/gi, "ho sakti hai"],
  [/\b(pls|plz)\b/gi, "please"],
  [/\bnai\b/gi, "nahi"],
];
