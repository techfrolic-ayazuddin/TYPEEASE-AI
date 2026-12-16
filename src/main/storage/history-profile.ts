/** Decide history policy before electron-store can create a settings file. */
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from "../../shared/settings/settings";

// Run before app readiness, logging, database creation or single-instance setup.
export function emptyProfile(directory: string): boolean {
  try {
    return readdirSync(directory).length === 0;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw error;
  }
}

const savedChoices = z.object({
  privacy: z.object({
    keepHistory: z.boolean(),
    historyRetention: z.enum(["7d", "30d", "90d", "forever"]),
    reviewRequired: z.literal(true).optional(),
  }),
});

export function readHistoryProfile(directory: string, wasEmpty: boolean) {
  const file = join(directory, "settings.json");
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SyntaxError();
  } catch (error) {
    if (error instanceof SyntaxError) {
      // Keep the original bytes for manual recovery. I/O errors must abort initialization.
      renameSync(file, join(directory, "settings.invalid-" + randomUUID() + ".json"));
    } else if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      const evidence =
        !emptyProfile(directory) &&
        readdirSync(directory).some((name) => /^(settings|typeease[.]db|secrets|config[.])/i.test(name));
      if (wasEmpty && !evidence) return { settings: structuredClone(DEFAULT_SETTINGS), expire: false };
    } else throw error;
  }
  const settings = normalizeSettings(raw);
  const privacy = settings.privacy;
  const intact = savedChoices.safeParse(raw).success;
  const expire = !!privacy.initialized && intact && !privacy.reviewRequired;
  if (!intact) privacy.reviewRequired = true;
  privacy.initialized = true;
  return { settings, expire };
}

export function resetExceptHistory(current: Settings): Settings {
  return { ...structuredClone(DEFAULT_SETTINGS), privacy: { ...current.privacy } };
}
