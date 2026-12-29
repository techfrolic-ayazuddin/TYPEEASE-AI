/**
 * TypeEase AI - App information and selection-assistance status from the main process.
 */
import { create } from "zustand";
import type { AppInfo, AppStatus, PauseAction } from "../../../shared/types/ipc";

interface AppState {
  info: AppInfo | null;
  status: AppStatus;
  load: () => Promise<void>;
  listen: () => () => void;
  pause: (action: PauseAction) => Promise<void>;
}

export const useAppStore = create<AppState>()((set) => ({
  info: null,
  status: { status: "active", pauseMode: "none", pausedUntil: null },
  load: async () => {
    const [info, status] = await Promise.all([
      window.electronAPI.app.getInfo(),
      window.electronAPI.app.getStatus(),
    ]);
    set({ info, status });
  },
  listen: () => window.electronAPI.app.onStatus((status) => set({ status })),
  pause: async (action) => {
    set({ status: await window.electronAPI.app.setPause(action) });
  },
}));

/** Human label for the current status, e.g. "Paused until 3:45 PM". */
export function statusDetail(status: AppStatus): string {
  if (status.status === "disabled") return "Help with selected text is off";
  if (status.status === "active") return "Ready for your selected text";
  if (status.pauseMode === "manual" || status.pausedUntil === null) return "Paused until you resume";
  return `Paused until ${new Date(status.pausedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}
