/** Opt-in development transcript for owner insertion acceptance; no provider or credential access. */
import type { Transcriber } from "./transcription";

export const VOICE_FIXTURE_TEXT = "TypeEase insertion test.\nनमस्ते — مرحبا — café 😀";

export function developmentVoiceFixture(
  packaged: boolean,
  flag: string | undefined,
): Transcriber | undefined {
  if (packaged || flag !== "1") return undefined;
  return {
    async transcribe(_audio, settings, signal) {
      if (signal.aborted) throw new Error("Fixture cancelled.");
      // Reject before the controller can invoke a writing provider, regardless of saved preferences.
      if (settings.mode !== "original" || settings.output !== "preserve")
        throw new Error("Insertion fixture: choose Original mode and Preserve output in Voice typing.");
      return VOICE_FIXTURE_TEXT;
    },
  };
}
