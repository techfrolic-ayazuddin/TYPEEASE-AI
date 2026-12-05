/**
 * TypeEase AI - Language instructions: keep the input language (default) or translate into the language
 * the user explicitly chose in the popup.
 */
import { LANGUAGE_LABEL, SCRIPT_LABEL, type Language, type Script } from "../../../shared/ai/types";

const PRESERVE_RULES = `Language rules (very important):
- Write the result in exactly the same language AND script as the input. Never translate.
- Hinglish (Hindi written in Latin letters) must stay Hinglish in Latin letters. Do not turn it into English and do not write it in Devanagari.
- Hindi in Devanagari must stay in Devanagari. Do not romanize it or translate it into English.
- Mixed Hindi-English text keeps its natural mix. Keep English technical terms such as frontend, backend, API, database, deployment, integration and website in English (Latin letters).
- Any other language (for example French, Spanish, Arabic, Bengali) stays in that language and script.`;

/** Instructions for writing in the input language. */
export function preserveLanguagePrompt(
  language: Language,
  script: Script,
  confident: boolean,
  strict: boolean,
): string {
  const detected =
    language === "unknown" || !confident
      ? "The input language could not be determined reliably on the device: identify it yourself and keep it."
      : `The input was detected on the device as ${LANGUAGE_LABEL[language]} written in ${SCRIPT_LABEL[script]} script.`;
  const strictRule = strict
    ? `\nA previous answer changed the language or script, which is not allowed. This time the "text" field must be in ${
        language === "unknown" ? "the input's own language" : LANGUAGE_LABEL[language]
      }${script === "other" ? "" : `, using ${SCRIPT_LABEL[script]} script`}, exactly like the input.`
    : "";
  return `${PRESERVE_RULES}\n${detected}${strictRule}`;
}

const TARGET_DETAILS: Partial<Record<Language, string>> = {
  hinglish:
    "Hinglish: Hindi written in Latin (Roman) letters, the way people type it in chat. Keep common English words where Hinglish speakers use them.",
  hi: "Hindi in Devanagari script. Keep English technical terms (frontend, backend, API, database, deployment, integration, website) in Latin letters.",
  mixed:
    "Hindi in Devanagari script mixed naturally with English words in Latin letters, the way Indian professionals write (English for technical and business terms, Hindi for the rest).",
  uk: "Ukrainian in Cyrillic script.",
  ur: "Urdu in Arabic (Nastaliq) script.",
  pa: "Punjabi in Gurmukhi script.",
  zh: "Simplified Chinese.",
};

/** Instructions for translating into an explicitly chosen output language. */
export function translatePrompt(target: Language, strict: boolean): string {
  const name = TARGET_DETAILS[target] ?? `${LANGUAGE_LABEL[target]}.`;
  const strictRule = strict
    ? `\nA previous answer was not written in ${LANGUAGE_LABEL[target]}. The "text" field must be entirely in ${LANGUAGE_LABEL[target]}.`
    : "";
  return `Language rules (very important):
- The user explicitly chose the output language. Write the result in ${name}
- Translate the meaning faithfully while applying the mode. Keep names, product names, URLs, numbers and code unchanged.${strictRule}`;
}
