/**
 * TypeEase AI - Persistent settings (electron-store) owned by the main process.
 */
import { resetExceptHistory } from "../storage/history-profile";
import Store from "electron-store";
import {
  DEFAULT_SETTINGS,
  SETTINGS_VERSION,
  SettingsSchema,
  SettingsUpdateSchema,
  applySettingsUpdate,
  type Settings,
  type SettingsUpdate,
} from "../../shared/settings/settings";
import { logger } from "./logging";

let settingsStore: Store<Settings> | null = null;

/** Created lazily so app paths (userData) are final before the file is opened. */
function store(): Store<Settings> {
  settingsStore ??= new Store<Settings>({
    name: "settings",
    clearInvalidConfig: false,
  });
  return settingsStore;
}

let current: Settings = DEFAULT_SETTINGS;
let subscribers: Array<(settings: Settings) => void> = [];

function persist(settings: Settings): void {
  store().store = settings;
  current = settings;
}

function notify(settings: Settings): void {
  for (const callback of subscribers) {
    try {
      callback(settings);
    } catch {
      logger.error("Settings subscriber failed");
    }
  }
}

/** The profile has already been validated before opening electron-store. */
export function initializeSettings(settings: Settings): Settings {
  persist(settings);
  logger.info("Settings loaded", { version: SETTINGS_VERSION });
  return current;
}

export function getSettings(): Settings {
  return current;
}

export function updateSetting(update: unknown): Settings {
  const parsed = SettingsUpdateSchema.safeParse(update);
  if (!parsed.success) {
    logger.warn("Rejected invalid settings update");
    throw new Error("Invalid settings update");
  }
  const next = applySettingsUpdate(current, parsed.data as SettingsUpdate);
  persist(next);
  logger.info("Setting updated", { path: parsed.data.path });
  notify(next);
  return next;
}

/**
 * Main-process-only update for state the renderer cannot write directly (pause state, per-app rules,
 * recently detected apps). The result is validated against the full schema before it is persisted.
 */
export function updateInternal(mutate: (draft: Settings) => Settings | void, reason: string): Settings {
  const draft = structuredClone(current);
  const next = SettingsSchema.parse(mutate(draft) ?? draft);
  persist(next);
  logger.debug("Settings updated internally", { reason });
  notify(next);
  return next;
}

export function resetSettings(): Settings {
  persist(resetExceptHistory(current));
  logger.info("Settings reset to defaults");
  notify(current);
  return current;
}

export function subscribeToSettings(callback: (settings: Settings) => void): () => void {
  subscribers.push(callback);
  return () => {
    subscribers = subscribers.filter((cb) => cb !== callback);
  };
}
