/** Live route beside the voice controls. */
import type { VoiceSettings } from "../../../shared/voice";
import { useAIState } from "./useAIState";
import { voiceRoute } from "./processing-route";

export function ProcessingRoute({ voice }: { voice: VoiceSettings }) {
  const state = useAIState();
  return (
    <div className="space-y-1 text-small text-fg-muted [overflow-wrap:anywhere]">
      <p role="status" aria-atomic="true" className="font-medium text-fg">
        {voiceRoute(voice, state)}
      </p>
      <p>Transcription, optional writing and corrective retries may each cost extra. Provider terms apply.</p>
    </div>
  );
}
