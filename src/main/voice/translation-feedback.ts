import { AIError } from "../ai/errors";
import { voiceResponseCodes, type VoiceIssue, type VoiceSettings } from "../../shared/voice";
import { VOICE_OUTPUT_LABELS } from "../../shared/voice-languages";

type Output = VoiceSettings["output"];

export function issueOf(error: unknown): VoiceIssue | undefined {
  if (!(error instanceof AIError)) return undefined;
  return voiceResponseCodes.find(code => code === error.options.code) ?? error.kind;
}

function language(output: Output) {
  return VOICE_OUTPUT_LABELS[output].split(" ")[0];
}

export function translationTimer(output: Output, show: (message: string) => void) {
  if (output === "preserve") return;
  return setTimeout(() => show(`Translating to ${language(output)}…`), 450);
}

const reasons: Partial<Record<VoiceIssue, string>> = {
  "plan-login": "Check ChatGPT sign-in in Settings → AI.",
  "plan-model": "Select a ChatGPT model in Settings → AI.",
  auth: "Check your writing provider’s API key in Settings → AI.",
  permission: "Your writing provider refused this request. Check permissions.",
  "not-configured": "Connect your writing provider in Settings → AI.",
  "model-access": "Check model access in Settings → AI.",
  "rate-limit": "Request limit reached. Wait before retrying.",
  quota: "Check your writing provider’s credit balance.",
  server: "Your provider is temporarily unavailable.",
  offline: "Check your internet connection.",
  timeout: "Your writing provider timed out.",
  "voice-length": "The answer reached the length limit. Try a shorter passage.",
  "voice-empty": "Your writing provider returned no text.",
  "voice-envelope": "The response wasn’t plain text.",
  "voice-incomplete": "The response was incomplete.",
  "voice-refusal": "The provider declined this request.",
  "voice-upstream": "Your provider reported a processing error.",
  "voice-validation": "The result didn’t pass language or content checks.",
  "voice-route": "Your writing settings changed. Start a new recording.",
};

export function failureMessage(output: Output, issue?: VoiceIssue) {
  const title = output === "preserve" ? "Formatting failed." : `Couldn’t translate to ${language(output)}.`;
  return title + " " + ((issue && reasons[issue]) || "Your original words are safe.");
}
