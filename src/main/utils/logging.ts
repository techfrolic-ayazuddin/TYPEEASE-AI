/**
 * TypeEase AI - Main-process logging (electron-log).
 *
 * Logs go to %APPDATA%/TypeEase AI/logs/typeease-ai.log (userData/logs).
 * Never log user-authored text, secrets or API keys.
 */
import { app } from "electron";
import log from "electron-log/main";
import { join } from "path";
import { redactSecrets } from "./redact";

log.transports.file.resolvePathFn = () => join(app.getPath("logs"), "typeease-ai.log");
log.transports.file.format = "[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}";
log.transports.file.maxSize = 5 * 1024 * 1024;
log.transports.console.format = "[{h}:{i}:{s}.{ms}] [{level}] {text}";
log.transports.file.level = app.isPackaged ? "info" : "debug";
log.transports.console.level = app.isPackaged ? false : "debug";

type Meta = Record<string, unknown>;

function format(message: string, meta?: Meta): string {
  return redactSecrets(meta ? `${message} ${JSON.stringify(meta)}` : message);
}

export const logger = {
  info: (message: string, meta?: Meta) => log.info(format(message, meta)),
  warn: (message: string, meta?: Meta) => log.warn(format(message, meta)),
  error: (message: string, meta?: Meta) => log.error(format(message, meta)),
  debug: (message: string, meta?: Meta) => log.debug(format(message, meta)),
};

export function getLogsDirectory(): string {
  return app.getPath("logs");
}

export function logStartupInfo(): void {
  logger.info("Application starting", {
    version: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged,
  });
}

export function logShutdown(): void {
  logger.info("Application shutting down");
}
