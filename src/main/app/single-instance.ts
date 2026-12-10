/**
 * TypeEase AI - Single instance lock. A second launch focuses the running window.
 */
import { app } from "electron";
import { showMainWindow } from "./lifecycle";
import { logger } from "../utils/logging";
import { isStartupLaunch } from "./startup";

/** Returns true when this process owns the lock and should continue starting. */
export function initializeSingleInstance(): boolean {
  if (!app.requestSingleInstanceLock()) return false;

  app.on("second-instance", (_event, args) => {
    if (isStartupLaunch(args)) return;
    logger.info("Second instance launched; focusing existing window");
    showMainWindow();
  });
  return true;
}
