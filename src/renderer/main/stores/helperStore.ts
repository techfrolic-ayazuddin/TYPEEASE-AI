/**
 * TypeEase AI - Native helper status mirrored from the main process.
 */
import { create } from "zustand";
import type { HelperStatus } from "../../../shared/types/helper";

interface HelperState {
  status: HelperStatus | null;
  load: () => Promise<void>;
  listen: () => () => void;
}

export const useHelperStore = create<HelperState>()((set) => ({
  status: null,
  load: async () => {
    try {
      set({ status: await window.electronAPI.helper.getStatus() });
    } catch {
      set({ status: null });
    }
  },
  listen: () => window.electronAPI.helper.onStatus((status) => set({ status })),
}));

export const HELPER_STATE_LABEL: Record<HelperStatus["state"], string> = {
  unavailable: "Not installed",
  stopped: "Stopped",
  starting: "Starting",
  connected: "Connected",
  disconnected: "Disconnected",
  failed: "Not running",
};

export function helperTone(
  state: HelperStatus["state"] | undefined,
): "success" | "warning" | "danger" | "neutral" {
  if (state === "connected") return "success";
  if (state === "starting" || state === "disconnected") return "warning";
  if (state === "failed" || state === "unavailable") return "danger";
  return "neutral";
}
