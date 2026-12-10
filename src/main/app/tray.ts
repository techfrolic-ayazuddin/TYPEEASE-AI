/**
 * TypeEase AI - Windows system tray icon and menu.
 *
 * Stage 3: pause/resume automatic detection, enable/disable selection assistance, Settings.
 * The icon is violet while Active and grey while Paused or Disabled.
 */
import { Menu, Tray, app, nativeImage, type MenuItemConstructorOptions } from "electron";
import activeIconPath from "../../../resources/tray-icon.png?asset";
import pausedIconPath from "../../../resources/tray-icon-paused.png?asset";
import type { AppStatus, PauseAction } from "../../shared/types/ipc";
import { showMainWindow, quitApp } from "./lifecycle";
import { logger } from "../utils/logging";

export interface TrayActions {
  getStatus: () => AppStatus;
  pause: (action: PauseAction) => void;
  setEnabled: (enabled: boolean) => void;
  openSettings: () => void;
  openVoice: () => void;
}

let tray: Tray | null = null;
let actions: TrayActions | null = null;
const icons = { active: nativeImage.createEmpty(), paused: nativeImage.createEmpty() };

// An isolated development profile (TYPEEASE_USER_DATA_DIR) is labelled so it can be told apart.
const isolatedDevProfile = (): boolean => !app.isPackaged && Boolean(process.env.TYPEEASE_USER_DATA_DIR);

export function initializeTray(trayActions: TrayActions): Tray {
  actions = trayActions;
  // nativeImage picks up @1.5x / @2x variants automatically for high-DPI displays.
  icons.active = nativeImage.createFromPath(activeIconPath);
  icons.paused = nativeImage.createFromPath(pausedIconPath);
  if (icons.active.isEmpty() || icons.paused.isEmpty()) logger.error("Tray icon failed to load");

  tray = new Tray(icons.active);
  // Windows convention: left-click opens the app; right-click shows the menu.
  tray.on("click", () => showMainWindow());
  tray.on("double-click", () => showMainWindow());
  updateTray();
  logger.info("System tray initialized");
  return tray;
}

/** Rebuild icon, tooltip and menu for the current status. */
export function updateTray(): void {
  if (!tray || !actions) return;
  const status = actions.getStatus();
  tray.setImage(status.status === "active" ? icons.active : icons.paused);
  tray.setToolTip(tooltip(status));
  tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenu(status, actions)));
}

export function tooltip(status: AppStatus): string {
  const suffix = isolatedDevProfile() ? " (test profile)" : "";
  return `TypeEase AI${suffix} — ${statusLabel(status)}`;
}

export function statusLabel(status: AppStatus): string {
  if (status.status === "disabled") return "Disabled";
  if (status.status === "active") return "Active";
  if (status.pauseMode === "manual" || status.pausedUntil === null) return "Paused until resumed";
  return `Paused until ${new Date(status.pausedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

/** Menu template (exported for tests). */
export function buildTrayMenu(status: AppStatus, act: TrayActions): MenuItemConstructorOptions[] {
  const enabled = status.status !== "disabled";
  const paused = status.status === "paused";
  return [
    { label: "Open TypeEase AI", click: () => showMainWindow() },
    { label: "Voice typing", click: () => act.openVoice() },
    { label: statusLabel(status), enabled: false },
    { type: "separator" },
    { label: "Pause for 15 minutes", enabled, click: () => act.pause("15m") },
    { label: "Pause for 1 hour", enabled, click: () => act.pause("1h") },
    { label: "Pause until resumed", enabled, click: () => act.pause("manual") },
    { label: "Resume detection", enabled: enabled && paused, click: () => act.pause("resume") },
    { type: "separator" },
    { label: enabled ? "Disable TypeEase AI" : "Enable TypeEase AI", click: () => act.setEnabled(!enabled) },
    { label: "Settings", click: () => act.openSettings() },
    { type: "separator" },
    { label: "Exit", click: () => quitApp() },
  ];
}

export function destroyTray(): void {
  tray?.destroy();
  tray = null;
}
