/**
 * TypeEase AI - Renderer mirror of the persisted settings owned by the main process.
 */
import { create } from "zustand";
import { captureConflictsWithVoice } from "../../../shared/capture-shortcut";
import { DEFAULT_SETTINGS, type Settings, type SettingsUpdate } from "../../../shared/settings/settings";
import { applySettingsUpdate } from "../../../shared/settings/settings";

interface SettingsState {
  settings: Settings;
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
  update: (update: SettingsUpdate) => Promise<boolean>;
  reset: () => Promise<boolean>;
  /** Subscribe to main-process changes. Returns an unsubscribe function. */
  listen: () => () => void;
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  error: null,

  load: async () => {
    try {
      set({ settings: await window.electronAPI.settings.get(), loaded: true, error: null });
    } catch {
      set({ loaded: true, error: "Settings could not be loaded. Defaults are shown." });
    }
  },

  update: async (update) => {
    const previous = get().settings;
    if (update.path === "voice") {
      const { shortcut, handsFreeShortcut } = update.value;
      if (handsFreeShortcut && handsFreeShortcut === shortcut) {
        set({ error: "Choose different shortcuts for Push-to-Talk and Hands-free." });
        return false;
      }
      if ([shortcut, handsFreeShortcut].some(key => key && captureConflictsWithVoice(previous.selection.captureShortcut, key))) {
        set({ error: "That shortcut is already assigned to Capture selected text." });
        return false;
      }
    }
    try {
      set({ settings: applySettingsUpdate(previous, update) }); // optimistic
      set({ settings: await window.electronAPI.settings.set(update), error: null });
      return true;
    } catch (error) {
      const conflict = error instanceof Error && error.message.includes("Voice shortcut unavailable");
      set({ settings: previous, error: conflict
        ? "Windows or another app has reserved that shortcut. Choose a different one."
        : "That setting could not be saved." });
      return false;
    }
  },

  reset: async () => {
    try {
      set({ settings: await window.electronAPI.settings.reset(), error: null });
      return true;
    } catch {
      return false;
    }
  },

  listen: () => window.electronAPI.settings.onChange((settings) => set({ settings })),
}));
