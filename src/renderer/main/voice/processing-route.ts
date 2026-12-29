/** Show the configured route without listing models or contacting a provider. */
import type { AIState } from "../../../shared/ai/providers";
import type { VoiceSettings } from "../../../shared/voice";
import { displayNameOf } from "../screens/settings/sections/ai/model";

export function writingDestination(state: AIState | null) {
  if (state?.providerMode === "mock") return "the built-in example, not to an AI service";
  const def = state?.providers.find((p) => p.id === state.activeProvider);
  const status = state?.statuses.find((s) => s.id === state.activeProvider);
  if (!def || !status) return "your AI provider";
  const missing = [!status.selectedModel && "no model chosen yet", !status.configured && "no API key saved yet"];
  const details = [status.selectedModel, ...missing].filter(Boolean).join(", ");
  return `${displayNameOf(def, status)} (${details})`;
}

export function voiceRoute(voice: VoiceSettings, state: AIState | null, plan = false) {
  const name = state?.providers.find((p) => p.id === voice.provider)?.name ?? voice.provider;
  const needsKey = state?.statuses.find((s) => s.id === voice.provider)?.configured === false;
  const first =
    `Your recording goes to ${name} (${voice.model}${needsKey ? ", no API key saved yet" : ""}), ` +
    "which turns it into text.";
  if (voice.mode === "original" && voice.output === "preserve")
    return first + " No other AI request is made.";
  const task =
    voice.mode === "original"
      ? "translate it"
      : voice.output === "preserve"
        ? "format it"
        : "format and translate it";
  return `${first} The text then goes to ${plan ? "your ChatGPT plan" : writingDestination(state)} to ${task}. That is a second request.`;
}
