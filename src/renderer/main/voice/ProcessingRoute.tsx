import { usePlan } from "../screens/settings/sections/usePlan";
/** Live route beside the voice controls. */
import type { VoiceSettings } from "../../../shared/voice";
import { useAIState } from "./useAIState";
import { writingDestination } from "./processing-route";

export function ProcessingRoute({ voice }: { voice: VoiceSettings }) {
  const state = useAIState();
  const { plan } = usePlan();
  const provider = state?.providers.find(p => p.id === voice.provider);
  const missing = state?.statuses.find(p => p.id === voice.provider)?.configured === false;
  const translation = voice.output !== "preserve";
  const writing = translation || voice.mode !== "original";
  return (
    <section aria-label="Processing route" className="space-y-2 rounded-xl border border-line p-4 text-small text-fg-muted [overflow-wrap:anywhere]">
      <dl role="status" aria-atomic="true" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt>Transcription</dt>
        <dd className="font-medium text-fg">{provider?.name ?? voice.provider} ({voice.model}){missing && " · API key missing"}</dd>
        {writing && <>
          <dt>{translation ? "Translation" : "Formatting"}</dt>
          <dd className="font-medium text-fg">{plan.formatting ? "ChatGPT plan" : writingDestination(state)}</dd>
        </>}
      </dl>
      <p>{writing ? "The transcript goes to your writing provider in one extra request." : "Only audio transcription is requested."} Providers may charge per request, including retries.</p>
    </section>
  );
}
