import { AIError } from "../ai/errors";
import { writingCap, fitsVoiceBudget, prepareSpeech, validateSpeech } from "./smart-format";
import type { AIProvider, GenerateRequest } from "../ai/types";
import { checkScript } from "../language/script-guard";
import { detectLanguage } from "../language/detector";
import type { Settings } from "../../shared/settings/settings";
import type { VoiceImprove } from "../../shared/voice";

/** One logical writing operation after complete assembly, with the same script guard as live review. */
export async function formatVoice(
  original: string,
  p: Omit<VoiceImprove, "session">,
  signal: AbortSignal,
  ai: AIProvider,
  writingStyle: Settings["writingStyle"],
  dispatch?: () => void,
  spokenCommands = false,
) {
  if (!original) throw new Error("Record and transcribe first.");
  if (p.mode === "original" && p.output === "preserve") return original;
  if (!fitsVoiceBudget(original, p.output, writingCap(ai.id)))
    throw new Error(
      "This transcript exceeds the single-request writing limit. Copy the original or record a shorter clip.",
    );
  const detected = detectLanguage(original);
  // Script-only conversion is appropriate only for detected Hindi/Roman Hindi.
  // Urdu and English need translation, not the Hindi transliteration prompt.
  const direction =
    p.mode === "original"
      ? p.output === "hinglish" && detected.language === "hi" && detected.script === "devanagari"
        ? ("hi-deva-to-latin" as const)
        : p.output === "hi" && detected.language === "hinglish"
          ? ("hi-latin-to-deva" as const)
          : undefined
      : undefined;
  const request: GenerateRequest = {
    ...prepareSpeech(original, writingStyle, p.mode !== "original"),
    spokenCommands: p.mode !== "original" && spokenCommands,
    mode: direction
      ? "transliterate"
      : p.mode === "original"
        ? "improve"
        : p.mode === "custom"
          ? "custom-instructions"
          : p.mode === "concise"
            ? "shorten"
            : p.mode,
    variation: null,
    voiceTransform: p.mode === "original" ? "original" : "styled",
    inputLanguage: detected.language,
    inputScript: detected.script,
    languageConfident: !detected.uncertain,
    outputLanguage: p.output === "preserve" ? "same" : p.output,
    ...(direction ? { transliterationDirection: direction } : {}),
    ...(p.mode === "custom" ? { customInstruction: p.instruction } : {}),
  };
  let text = "";
  // A validation warning ends this conversion. Keep the original available.
  signal.throwIfAborted();
  dispatch?.();
  for await (const event of ai.generate(request, signal)) {
    if (event.type !== "done") continue;
    if (event.warning) throw new AIError("bad-response", "Voice output validation failed.", {code: "voice-validation"});
    text = event.text;
  }
  if (
    !text.trim() ||
    !validateSpeech(request.text, text, writingStyle, p.output === "preserve", request.spokenCommands, p.output === "en") ||
    !checkScript({
      voiceOutput: true,
      input: request.text,
      inputLanguage: request.inputLanguage,
      inputScript: request.inputScript,
      target: p.output === "preserve" ? request.inputLanguage : p.output,
      explicitTarget: p.output !== "preserve",
      protectedTerms: request.writingStyle?.enabled ? request.writingStyle.dictionary : [],
      output: text,
    }).ok
  )
    throw new AIError("bad-response", "Voice output validation failed.", {code: "voice-validation"});
  return text;
}
