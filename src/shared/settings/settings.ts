/**
 * TypeEase AI - Settings schema and pure update logic.
 *
 * Shared by the main process (persistence, validation) and the renderer (types, defaults).
 * Stage 1 stores only basic app preferences. AI keys, writing history and similar data
 * belong to later stages and must use dedicated secure storage, not this file.
 */
import { z } from "zod";
import { approvedVoiceShortcut } from "../voice-shortcut";
import { VoiceSettingsSchema } from "../voice";
import { captureConflictsWithVoice, DEFAULT_CAPTURE_SHORTCUT, validateCaptureShortcut } from "../capture-shortcut";
import { DefaultWritingModeSchema as WritingModeSchema } from "../ai/types";

/** Per-app detection mode (duplicated from shared/types/helper to keep this module dependency-free). */
export const SettingsAppModeSchema = z.enum(["uia-auto", "clipboard-auto", "hotkey-only", "disabled"]);

/** Process names are stored lower-case, without a path. */
export const ProcessNameSchema = z
  .string()
  .trim()
  .min(5)
  .max(128)
  .regex(/^[^\\/:*?"<>|]+\.exe$/i, "Use an executable name such as notepad.exe")
  .transform((v) => v.toLowerCase());

export const SelectedAppsSchema = z
  .array(ProcessNameSchema)
  .max(100)
  .transform((apps) => [...new Set(apps)]);

export const PauseStateSchema = z.object({
  /** none = active; timed = until `until`; manual = until resumed. */
  mode: z.enum(["none", "timed", "manual"]).catch("none").default("none"),
  until: z.number().int().nonnegative().nullable().catch(null).default(null),
});
export type PauseState = z.infer<typeof PauseStateSchema>;

export const SETTINGS_VERSION = 5;

/** Stage 5: OpenAI model tier (model IDs live in src/main/ai/config/models.ts). */
export const ModelTierSchema = z.enum(["fast", "quality"]);
export type ModelTier = z.infer<typeof ModelTierSchema>;

export const INTERFACE_SCALES = [90, 100, 110] as const;
export const InterfaceScaleSchema = z.union([z.literal(90), z.literal(100), z.literal(110)]);
export type InterfaceScale = z.infer<typeof InterfaceScaleSchema>;

/** Recover valid individual map entries when one stored preference is damaged. */
function storedMap<K extends z.ZodString | typeof ProcessNameSchema, V extends z.ZodType>(key: K, value: V) {
  return z
    .preprocess(
      (input) => {
        if (!input || typeof input !== "object" || Array.isArray(input)) return {};
        return Object.fromEntries(
          Object.entries(input).flatMap(([name, item]) => {
            const k = key.safeParse(name),
              v = value.safeParse(item);
            return k.success && v.success ? [[k.data, v.data]] : [];
          }),
        );
      },
      z.record(key, value),
    )
    .prefault({});
}

import { WritingStyleSchema, normalizeWritingStyle } from "./writing-style";

export const SettingsSchema = z.object({
  voice: VoiceSettingsSchema.catch(() => VoiceSettingsSchema.parse({})).prefault({}),
  writingStyle: z.preprocess(normalizeWritingStyle, WritingStyleSchema),
  version: z.literal(SETTINGS_VERSION).catch(SETTINGS_VERSION),
  apps: z
    .object({
      restrictToSelected: z.boolean().catch(false).default(false),
      selectedApps: SelectedAppsSchema.catch([]).default([]),
      globalWritingMode: WritingModeSchema.catch("improve").default("improve"),
      defaultWritingModes: storedMap(ProcessNameSchema, WritingModeSchema),
    })
    .prefault({}),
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
      theme: z.enum(["dark", "light", "system"]).catch("dark").default("dark"),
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
      /** Register the global selection capture shortcut. */
      hotkeyEnabled: z.boolean().catch(true).default(true),
      captureShortcut: z.string().transform((value, ctx) => {
        const result = validateCaptureShortcut(value);
        if (result.ok) return result.accelerator;
        ctx.addIssue({ code: "custom", message: result.message });
        return z.NEVER;
      }).catch(DEFAULT_CAPTURE_SHORTCUT).default(DEFAULT_CAPTURE_SHORTCUT),
      /** Minimum selection length (characters) for automatic detection and capture. */
      minLength: z.number().int().min(1).max(50).catch(2).default(2),
      /** Pause of automatic detection (persisted so it survives a restart). */
      pause: PauseStateSchema.catch({ mode: "none", until: null }).prefault({}),
      /** User overrides of the default per-app rules: process name -> mode. */
      appRules: storedMap(z.string().max(128), SettingsAppModeSchema),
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
      models: storedMap(z.string().max(32), z.string().max(200)),
      /** Extra non-secret config per provider (region, workspaceId, baseURL, displayName). Main-managed. */
      config: storedMap(z.string().max(32), storedMap(z.string().max(32), z.string().max(2048))),
    })
    .prefault({}),
  privacy: z
    .object({
      /** Stage 9: whether to store original + improved text in writing history. */
      keepHistory: z.boolean().catch(false).default(false),
      initialized: z.literal(true).optional().catch(undefined),
      reviewRequired: z.literal(true).optional().catch(undefined),
      /** Stage 9: how long to keep history entries before automatic pruning. */
      historyRetention: z.enum(["7d", "30d", "90d", "forever"]).catch("forever").default("forever"),
    })
    .prefault({}),
});

export type Settings = z.infer<typeof SettingsSchema>;

// Only an empty profile gets the seven-day suggestion. Unknown stored durations stay Forever.
export const DEFAULT_SETTINGS: Settings = SettingsSchema.parse({
  privacy: { keepHistory: false, historyRetention: "7d", initialized: true },
});

/** Every renderer-writable setting, with a typed value. Anything else is rejected. */
export const SettingsUpdateSchema = z.discriminatedUnion("path", [
  z.object({ path: z.literal("apps.restrictToSelected"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("apps.selectedApps"), value: SelectedAppsSchema }).strict(),
  z.object({ path: z.literal("voice"), value: VoiceSettingsSchema }).strict(),
  z.object({ path: z.literal("writingStyle"), value: WritingStyleSchema }).strict(),
  z.object({ path: z.literal("apps.globalWritingMode"), value: WritingModeSchema }).strict(),
  z
    .object({
      path: z.literal("apps.defaultWritingModes"),
      value: z.object({ process: ProcessNameSchema, mode: WritingModeSchema.nullable() }).strict(),
    })
    .strict(),
  z.object({ path: z.literal("general.launchAtStartup"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("general.closeToTray"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("general.minimizeToTray"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("appearance.theme"), value: z.enum(["dark", "light", "system"]) }).strict(),
  z.object({ path: z.literal("appearance.interfaceScale"), value: InterfaceScaleSchema }).strict(),
  z.object({ path: z.literal("appearance.reduceMotion"), value: z.boolean() }).strict(),
  z.object({ path: z.literal("privacy.confirmHistory"), value: z.literal(true) }).strict(),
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
  const source = z.record(z.string(), z.unknown()).safeParse(input);
  const raw = source.success ? source.data : {};
  if (typeof raw.version === "number" && raw.version > SETTINGS_VERSION)
    throw new Error("Settings belong to a newer TypeEase version");
  // v1, v2 and v3 are additive. Validate each section independently so a damaged
  // section cannot reset a healthy privacy or provider preference.
  const normalized = { ...raw, version: SETTINGS_VERSION };
  for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>) {
    if (key !== "version" && (!raw[key] || typeof raw[key] !== "object" || Array.isArray(raw[key])))
      delete (normalized as Record<string, unknown>)[key];
  }
  return SettingsSchema.parse(normalized);
}

/** Return a new Settings object with the update applied. Does not mutate `current`. */
export function applySettingsUpdate(current: Settings, update: SettingsUpdate): Settings {
  if (update.path === "privacy.confirmHistory") {
    const next = structuredClone(current);
    delete next.privacy.reviewRequired;
    return next;
  }
  if (update.path === "voice") {
    const toggle = update.value.handsFreeShortcut;
    if (toggle && toggle === update.value.shortcut) throw new Error("Choose different shortcuts for each voice mode.");
    if (toggle && (captureConflictsWithVoice(current.selection.captureShortcut, toggle) || !approvedVoiceShortcut(toggle)))
      throw new Error("Choose an available hands-free shortcut.");
    if (update.value.shortcut !== current.voice.shortcut &&
        captureConflictsWithVoice(current.selection.captureShortcut, update.value.shortcut)) {
      throw new Error("That shortcut is already assigned to Capture selected text.");
    }
    if (
      update.value.shortcut !== current.voice.shortcut &&
      update.value.shortcut &&
      !approvedVoiceShortcut(update.value.shortcut)
    )
      throw new Error("Choose a supported two-key or Ctrl+Shift voice shortcut");
    return SettingsSchema.parse({ ...current, voice: update.value });
  }
  if (update.path === "writingStyle") return SettingsSchema.parse({ ...current, writingStyle: update.value });
  if (update.path === "apps.defaultWritingModes") {
    const next = structuredClone(current);
    const { process, mode } = update.value;
    if (mode === null) delete next.apps.defaultWritingModes[process];
    else next.apps.defaultWritingModes[process] = mode;
    return SettingsSchema.parse(next);
  }
  const [section, key] = update.path.split(".") as [keyof Settings, string];
  const next = structuredClone(current) as Record<string, unknown>;
  next[section] = { ...(next[section] as Record<string, unknown>), [key]: update.value };
  return SettingsSchema.parse(next);
}
