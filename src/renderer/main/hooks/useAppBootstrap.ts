/**
 * TypeEase AI - Loads main-process state and wires app-wide behaviours.
 */
import { useEffect } from "react";
import { isSettingsSectionId, resolveShortcut } from "../navigation";
import { useAppStore } from "../stores/appStore";
import { useHelperStore } from "../stores/helperStore";
import { useSettingsStore } from "../stores/settingsStore";
import { useStore } from "../stores/uiStore";

export function useAppBootstrap(): void {
  const reduceMotion = useSettingsStore((s) => s.settings.appearance.reduceMotion);

  // Initial data + live settings updates from the main process.
  useEffect(() => {
    void useSettingsStore.getState().load();
    useAppStore
      .getState()
      .load()
      .catch(() => window.electronAPI.log.write({ level: "warn", message: "App info unavailable" }));
    void useHelperStore.getState().load();
    const stopSettings = useSettingsStore.getState().listen();
    const stopHelper = useHelperStore.getState().listen();
    const stopStatus = useAppStore.getState().listen();
    // Tray → Settings (and other main-process navigation requests).
    const stopNavigate = window.electronAPI.app.onNavigate((request) => {
      const ui = useStore.getState();
      if (request.screen === "settings" && isSettingsSectionId(request.section))
        ui.openSettings(request.section);
      else ui.setActiveScreen(request.screen);
    });
    return () => {
      stopSettings();
      stopHelper();
      stopStatus();
      stopNavigate();
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", reduceMotion);
  }, [reduceMotion]);

  // Window-local keyboard shortcuts.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      const action = resolveShortcut(event);
      if (!action) return;
      event.preventDefault();
      const ui = useStore.getState();
      if (action.type === "navigate") ui.setActiveScreen(action.screen);
      else if (action.type === "toggle-sidebar") ui.toggleSidebar();
      else ui.requestSearchFocus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
