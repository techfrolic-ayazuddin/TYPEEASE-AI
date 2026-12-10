/**
 * TypeEase AI - Window lifecycle: close-to-tray, minimize-to-tray, show/hide, quitting.
 */
import { app, type BrowserWindow } from "electron";
import { getSettings } from "../utils/settings";
import { logger } from "../utils/logging";

let isQuitting = false;
let mainWindowRef: BrowserWindow | null = null;

export function initializeAppLifecycle(): void {
  app.on("before-quit", () => {
    isQuitting = true;
  });
  // The app lives in the tray; it only exits through Exit / app.quit().
  app.on("window-all-closed", () => undefined);
}

/** Attach close/minimize behaviour to the main window. */
export function setMainWindow(window: BrowserWindow): void {
  mainWindowRef = window;

  window.on("close", (event) => {
    if (isQuitting) return;
    event.preventDefault();
    if (getSettings().general.closeToTray) {
      hideMainWindow();
      logger.info("Main window hidden to tray");
    } else {
      quitApp();
    }
  });

  window.on("minimize", () => {
    if (getSettings().general.minimizeToTray) hideMainWindow();
  });

  window.on("closed", () => {
    mainWindowRef = null;
  });
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindowRef && !mainWindowRef.isDestroyed() ? mainWindowRef : null;
}

export function showMainWindow(): void {
  const window = getMainWindow();
  if (!window) return;
  window.setSkipTaskbar(false);
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

export function hideMainWindow(): void {
  const window = getMainWindow();
  if (!window) return;
  window.hide();
  window.setSkipTaskbar(true);
}

export function isAppQuitting(): boolean {
  return isQuitting;
}

export function markAppQuitting(value: boolean): void { isQuitting = value; }

/** Fully exit the application (tray Exit, renderer Quit). */
export function quitApp(): void {
  isQuitting = true;
  app.quit();
}
