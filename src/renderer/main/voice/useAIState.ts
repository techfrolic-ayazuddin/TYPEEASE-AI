/** Subscribe to the current routing state without triggering discovery. */
import { useEffect, useState } from "react";
import type { AIState } from "../../../shared/ai/providers";

export function useAIState(): AIState | null {
  const [state, setState] = useState<AIState | null>(null);
  useEffect(() => {
    let active = true;
    void window.electronAPI.ai
      .getState()
      .then((s) => active && setState(s))
      .catch(() => {});
    const unsubscribe = window.electronAPI.ai.onState((state) => {
      active = false;
      setState(state);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return state;
}
