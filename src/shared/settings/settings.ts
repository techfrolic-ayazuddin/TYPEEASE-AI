/**
 * TypeEase AI - Settings schema and pure update logic.
 *
 * Shared by the main process (persistence, validation) and the renderer (types, defaults).
 * Stage 1 stores only basic app preferences. AI keys, writing history and similar data
 * belong to later stages and must use dedicated secure storage, not this file.
 */
import { z } from "zod";

/** Per-app detection mode (duplicated from shared/types/helper to keep this module dependency-free). */
export const SettingsAppModeSchema = z.enum(["uia-auto", "clipboard-auto", "hotkey-only", "disabled"]);

/** Process names are stored lower-case, without a path. */
export const ProcessNameSchema = z
  .string()
  .min(5)
  .max(128)
  .regex(/^[^\\/:*?"<>|]+\.exe$/i, "Use an executable name such as notepad.exe")
  .transform((v) => v.toLowerCase());

export const PauseStateSchema = z.object({
  /** none = active; timed = until `until`; manual = until resumed. */
  mode: z.enum(["none", "timed", "manual"]).catch("none").default("none"),
  until: z.number().int().nonnegative().nullable().catch(null).default(null),
});
export type PauseState = z.infer<typeof PauseStateSchema>;

export const SETTINGS_VERSION = 3;

/** Stage 5: OpenAI model tier (model IDs live in src/main/ai/config/models.ts). */
export const ModelTierSchema = z.enum(["fast", "quality"]);
export type ModelTier = z.infer<typeof ModelTierSchema>;

export const INTERFACE_SCALES = [90, 100, 110] as const;
export const InterfaceScaleSchema = z.union([z.literal(90), z.literal(100), z.literal(110)]);
export type InterfaceScale = z.infer<typeof InterfaceScaleSchema>;

export const SettingsSchema = z.object({
  version: z.literal(SETTINGS_VERSION).catch(SETTINGS_VERSION),
  general: z
    .object({
      launchAtStartup: z.boolean().catch(false).default(false),
      closeToTray: z.boolean().catch(true).default(true),
      minimizeToTray: z.boolean().catch(false).default(false),
    })
    .prefault({}),
  language: z
    .object({
      /** Only English is available for the interface in Stage 1. */
      interface: z.enum(["en"]).catch("en").default("en"),
    })
    .prefault({}),
  appearance: z
    .object({
      /** Only the dark theme ships in Stage 1. */
      theme: z.enum(["dark"]).catch("dark").default("dark"),
      interfaceScale: InterfaceScaleSchema.catch(100).default(100),
      reduceMotion: z.boolean().catch(false).default(false),
    })
    .prefault({}),
  selection: z
    .object({
      /** Master switch for selection assistance (tray: Enable/Disable TypeEase AI). */
      enabled: z.boolean().catch(true).default(true),
      /** Show the floating "Improve" button after selecting text with the mouse (automatic detection). */
      showButton: z.boolean().catch(true).default(true),
      /** Register the global Ctrl+Alt+Space fallback shortcut. */
      hotkeyEnabled: z.boolean().catch(true).default(true),
      /** Minimum selection length (characters) for automatic detection and capture. */
      minLength: z.number().int().min(1).max(50).catch(2).default(2),
      /** Pause of automatic detection (persisted so it survives a restart). */
      pause: PauseStateSchema.catch({ mode: "none", until: null }).prefault({}),
      /** User overrides of the default per-app rules: process name -> mode. */
      appRules: z.record(z.string().max(128), SettingsAppModeSchema).catch({}).default({}),
      /** Recently detected applications (names only), newest first, for Settings → Apps. */
      knownApps: z
        .array(
          z.object({ process: z.string().max(128), name: z.string().max(260), lastSeen: z.number().int() }),
        )
        .max(40)
        .catch([])
        .default([]),
    })
    .prefault({}),
  /**
   * Stage 5: AI preferences. Added inside version 2: missing in older files, filled from defaults. The
   * OpenAI API key is NOT stored here (encrypted in secrets.json, main process only).
   */
  ai: z
    .object({
      modelTier: ModelTierSchema.catch("fast").default("fast"),
      /** Stage 7: the active provider used for writing (one of the registry ids). */
      activeProvider: z.string().max(32).catch("openai").default("openai"),
      /** Selected model id per provider: providerId -> modelId. Main-managed (via IPC), not renderer-written. */
      models: z.record(z.string().max(32), z.string().max(200)).catch({}).default({}),
      /** Extra non-secret config per provider (region, workspaceId, baseURL, displayName). Main-managed. */
      config: z
        .record(z.string().max(32), z.record(z.string().max(32), z.string().max(2048)))
        .catch({})
        .default({}),
    })
    .prefault({}),
  privacy: z
    .object({
      /** Stage 9: whether to store original + improved text in writing history. */
      keepHistory: z.boolean().catch(true).default(true),
      /** Stage 9: how long to keep history entries before automatic pruning. */
      historyRetention: z.enum(["7d", "30d", "90d", "forever"]).catch("forever").default("forever"),
    })
    .prefault({}),
});

export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({});

/** Every renderer-writable setting, with a typed value. Anything else is rejected. */
export const SettingsUpdateSchema = z.discriminatedUnion("path", [
  z.object({ path: z.literal("general.launchAtStartup"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("general.closeToTray"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("general.minimizeToTray"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("appearance.interfaceScale"), value: InterfaceScaleSchema }).strict(),
  z.object({ path: z.literal("appearance.reduceMotion"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("privacy.keepHistory"), value: z.boolean() }).strict(),
  z
    .object({
      path: z.literal("privacy.historyRetention"),
      value: z.enum(["7d", "30d", "90d", "forever"]),
    })
    .strict(),
  z.object({ path: z.literal("selection.showButton"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("selection.hotkeyEnabled"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("selection.enabled"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("selection.minLength"), value: z.number().int().min(1).max(50) }).strict(),
  z.object({ path: z.literal("ai.modelTier"), value: ModelTierSchema }).strict(),
]);

export type SettingsUpdate = z.infer<typeof SettingsUpdateSchema>;

/** Normalise any stored or unknown value into a valid Settings object. */
export function normalizeSettings(input: unknown): Settings {
  const parsed = SettingsSchema.safeParse(input ?? {});
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

/** Return a new Settings object with the update applied. Does not mutate `current`. */
export function applySettingsUpdate(current: Settings, update: SettingsUpdate): Settings {
  const [section, key] = update.path.split(".") as [keyof Settings, string];
  const next = structuredClone(current) as Record<string, unknown>;
  next[section] = { ...(next[section] as Record<string, unknown>), [key]: update.value };
  return SettingsSchema.parse(next);
}
