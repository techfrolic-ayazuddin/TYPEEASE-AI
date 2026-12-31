/**
 * TypeEase AI - UI state (navigation, sidebar). Persisted to localStorage.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ScreenId, SettingsSectionId } from "../navigation";

export type { ScreenId } from "../navigation";

interface UIState {
  activeScreen: ScreenId;
  settingsSection: SettingsSectionId;
  sidebarCollapsed: boolean;
  /** Incremented to ask the History search field to take focus. */
  searchFocusRequest: number;
  voiceOpen: boolean;
  setVoiceOpen: (open: boolean) => void;
  setActiveScreen: (screen: ScreenId) => void;
  openSettings: (section?: SettingsSectionId) => void;
  setSettingsSection: (section: SettingsSectionId) => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  requestSearchFocus: () => void;
}

export const useStore = create<UIState>()(
  persist(
    (set) => ({
      activeScreen: "dashboard",
      settingsSection: "general",
      sidebarCollapsed: false,
      searchFocusRequest: 0,
      voiceOpen: false,
      setVoiceOpen: (open) => set({ voiceOpen: open }),
      setActiveScreen: (screen) => set({ activeScreen: screen }),
      openSettings: (section) =>
        set((state) => ({ activeScreen: "settings", settingsSection: section ?? state.settingsSection })),
      setSettingsSection: (section) => set({ settingsSection: section }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
      requestSearchFocus: () =>
        set((state) => ({ activeScreen: "history", searchFocusRequest: state.searchFocusRequest + 1 })),
    }),
    {
      name: "typeease-ui-state",
      version: 2,
      partialize: (state) => ({
        activeScreen: state.activeScreen,
        settingsSection: state.settingsSection,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
      migrate: () => ({ activeScreen: "dashboard", settingsSection: "general", sidebarCollapsed: false }),
    },
  ),
);
