/** Show the configured route without listing models or contacting a provider. */
import type { AIState } from "../../../shared/ai/providers";
import type { VoiceSettings } from "../../../shared/voice";
import { displayNameOf } from "../screens/settings/sections/ai/model";

export function writingDestination(state: AIState | null) {
  if (state?.providerMode === "mock") return "local writing simulation";
  const def = state?.providers.find((p) => p.id === state.activeProvider);
  const status = state?.statuses.find((s) => s.id === state.activeProvider);
  if (!def || !status) return "writing provider unavailable";
  return [
    displayNameOf(def, status),
    status.selectedModel || "choose a writing model",
    !status.configured && "key required",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function voiceRoute(voice: VoiceSettings, state: AIState | null) {
  const name = state?.providers.find((p) => p.id === voice.provider)?.name ?? voice.provider;
  const needsKey = state?.statuses.find((s) => s.id === voice.provider)?.configured === false;
  const first =
    "Audio → " +
    name +
    " transcription · " +
    voice.model +
    (needsKey ? " · key required" : "") +
    " → transcript";
  if (voice.mode === "original" && voice.output === "preserve") return first + ". No writing request.";
  return (
    first +
    " → Writing · " +
    writingDestination(state) +
    " → final text. The writing step handles " +
    (voice.mode === "original"
      ? "language conversion"
      : voice.output === "preserve"
        ? "enhancement"
        : "enhancement and language conversion") +
    "."
  );
}
