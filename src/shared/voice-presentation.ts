/** Shared window and renderer presentation rules for the held Voice Typing phases. */
import type { PttPhase } from "./voice-ptt";

export function voicePresentation(phase: PttPhase) {
  const expanded = phase === "review" || phase === "error";
  const processing = ["preparing", "stopping", "transcribing", "improving", "inserting"].includes(phase);
  return { expanded, processing };
}
