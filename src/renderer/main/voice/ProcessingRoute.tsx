import { usePlan } from "../screens/settings/sections/usePlan";
/** Live route beside the voice controls. */
import type { VoiceSettings } from "../../../shared/voice";
import { useAIState } from "./useAIState";
import { voiceRoute } from "./processing-route";

export function ProcessingRoute({ voice }: { voice: VoiceSettings }) {
  const state = useAIState();
  const { plan } = usePlan();
  return (
    <div className="space-y-1 text-small text-fg-muted [overflow-wrap:anywhere]">
      <p role="status" aria-atomic="true" className="font-medium text-fg">
        {voiceRoute(voice, state, plan.formatting)}
      </p>
      <p>Your provider may charge for each request, including retries.</p>
    </div>
  );
}
