import { describe, expect, it } from "vitest";
import { DEFAULT_WRITING_STYLE } from "../../src/shared/settings/writing-style";
import {
  DEFAULT_SETTINGS,
  SETTINGS_VERSION,
  SettingsUpdateSchema,
  applySettingsUpdate,
  normalizeSettings,
} from "../../src/shared/settings/settings";

describe("settings defaults", () => {
  it("uses the documented defaults (Stage 1–5)", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      version: SETTINGS_VERSION,
      voice: {
        minutes: 2,
        enabled: false,
        spokenCommands: false,
        showOverlay: true,
        autoInsert: false,
        feedbackSound: false,
        instruction: "",
        deviceId: "",
        language: "auto",
        output: "preserve",
        mode: "original",
        provider: "openai",
        model: "gpt-4o-mini-transcribe",
        shortcut: "Control+Space",
        holdMs: 300,
      },
      writingStyle: DEFAULT_WRITING_STYLE,
      apps: {
        restrictToSelected: false,
        selectedApps: [],
        globalWritingMode: "improve",
        defaultWritingModes: {},
      },
      general: { launchAtStartup: false, closeToTray: true, minimizeToTray: false },
      language: { interface: "en" },
      appearance: { theme: "dark", interfaceScale: 100, reduceMotion: false },
      selection: {
        enabled: true,
        showButton: true,
        hotkeyEnabled: true,
        captureShortcut: "Ctrl+Alt+Space",
        minLength: 2,
        pause: { mode: "none", until: null },
        appRules: {},
        knownApps: [],
      },
      ai: { modelTier: "fast", activeProvider: "openai", models: {}, config: {} },
      privacy: { keepHistory: false, historyRetention: "7d", initialized: true },
    });
  });

  it("stores no AI credentials", () => {
    expect(JSON.stringify(DEFAULT_SETTINGS)).not.toMatch(/apiKey|token|secret/i);
  });
});

describe("normalizeSettings", () => {
  it("fills missing sections with defaults", () => {
    expect(normalizeSettings({ general: { closeToTray: false } }).general).toEqual({
      ...DEFAULT_SETTINGS.general,
      closeToTray: false,
    });
  });

  it("replaces invalid values and drops unknown keys", () => {
    const result = normalizeSettings({
      appearance: { theme: "neon", interfaceScale: 250, reduceMotion: "yes" },
      ai: { apiKey: "sk-should-not-survive", modelTier: "turbo" },
      futureSection: { x: 1 },
    });
    expect(result.appearance).toEqual(DEFAULT_SETTINGS.appearance);
    // Stage 5: an API key can never live in settings, even if a file contains one.
    expect(result.ai).toEqual({ modelTier: "fast", activeProvider: "openai", models: {}, config: {} });
    expect(JSON.stringify(result)).not.toContain("sk-should-not-survive");
    expect(result).not.toHaveProperty("futureSection");
  });

  it("handles null and non-object input", () => {
    const recovered = { ...DEFAULT_SETTINGS, privacy: { keepHistory: false, historyRetention: "forever" } };
    expect(normalizeSettings(null)).toEqual(recovered);
    expect(normalizeSettings("garbage")).toEqual(recovered);
  });
});

describe("SettingsUpdateSchema", () => {
  it("accepts every renderer-writable setting with a valid value", () => {
    const valid = [
      { path: "general.launchAtStartup", value: true },
      { path: "general.closeToTray", value: false },
      { path: "general.minimizeToTray", value: true },
      { path: "appearance.interfaceScale", value: 110 },
      { path: "appearance.reduceMotion", value: true },
      { path: "privacy.keepHistory", value: false },
      { path: "selection.showButton", value: false },
      { path: "selection.hotkeyEnabled", value: false },
      { path: "selection.enabled", value: false },
      { path: "selection.minLength", value: 5 },
    ];
    for (const update of valid) expect(SettingsUpdateSchema.safeParse(update).success).toBe(true);
  });

  it.each([
    ["wrong value type", { path: "general.closeToTray", value: "yes" }],
    ["unsupported scale", { path: "appearance.interfaceScale", value: 125 }],
    ["unknown path", { path: "ai.apiKey", value: "sk-123" }],
    ["prototype pollution path", { path: "__proto__.polluted", value: true }],
    ["extra keys", { path: "general.closeToTray", value: true, extra: 1 }],
    ["renderer writing pause state", { path: "selection.pause", value: { mode: "manual", until: null } }],
    ["renderer writing app rules", { path: "selection.appRules", value: { "cmd.exe": "uia-auto" } }],
    ["min length out of range", { path: "selection.minLength", value: 0 }],
    ["missing value", { path: "general.closeToTray" }],
    ["not an object", "general.closeToTray=true"],
  ])("rejects %s", (_name, payload) => {
    expect(SettingsUpdateSchema.safeParse(payload).success).toBe(false);
  });
});

describe("applySettingsUpdate", () => {
  it("returns a new object with only the targeted value changed", () => {
    const next = applySettingsUpdate(DEFAULT_SETTINGS, { path: "general.closeToTray", value: false });
    expect(next.general.closeToTray).toBe(false);
    expect(next.general.launchAtStartup).toBe(DEFAULT_SETTINGS.general.launchAtStartup);
    expect(next.appearance).toEqual(DEFAULT_SETTINGS.appearance);
    expect(DEFAULT_SETTINGS.general.closeToTray).toBe(true); // not mutated
  });

  it("applies interface scale changes", () => {
    expect(
      applySettingsUpdate(DEFAULT_SETTINGS, { path: "appearance.interfaceScale", value: 90 }).appearance
        .interfaceScale,
    ).toBe(90);
  });
});

describe("existing preferences", () => {
  it.each([1, 2, 3, 4])("preserves settings from version %i and fills missing fields", (version) => {
    const privacy = { keepHistory: false, historyRetention: "30d" };
    const ai = { activeProvider: "groq", models: { groq: "chosen-model" } };
    const selection = { hotkeyEnabled: false, appRules: { "app.exe": "disabled" } };
    expect(normalizeSettings({ version, privacy, ai, selection, language: null })).toMatchObject({
      version: SETTINGS_VERSION,
      privacy,
      ai,
      selection,
      language: DEFAULT_SETTINGS.language,
    });
  });
  it("rejects an unknown future version before saving", () => {
    expect(() => normalizeSettings({ version: 999 })).toThrow(/newer/);
  });
});

it.each(["light", "dark", "system"] as const)(
  "restores %s theme and per-app preferences after serialization",
  (theme) => {
    let prefs = applySettingsUpdate(DEFAULT_SETTINGS, { path: "appearance.theme", value: theme });
    const path = "apps.defaultWritingModes";
    prefs = applySettingsUpdate(
      prefs,
      SettingsUpdateSchema.parse({ path, value: { process: "EDITOR.EXE", mode: "rewrite" } }),
    );
    const restored = normalizeSettings(JSON.parse(JSON.stringify(prefs)));
    expect(restored.appearance.theme).toBe(theme);
    expect(restored.apps.defaultWritingModes["editor.exe"]).toBe("rewrite");
    expect(
      applySettingsUpdate(restored, { path, value: { process: "editor.exe", mode: null } }).apps
        .defaultWritingModes,
    ).toEqual({});
  },
);
it("preserves valid models, detection rules and nested provider config alongside damaged entries", () => {
  const prefs = normalizeSettings({
    version: 2,
    ai: { models: { google: "saved", invalid: 3 }, config: { custom: { displayName: "Work", invalid: 31 } } },
    selection: { appRules: { "a.exe": "disabled", broken: 5 } },
  });
  expect(prefs.ai.models).toEqual({ google: "saved" });
  expect(prefs.ai.config.custom).toEqual({ displayName: "Work" });
  expect(prefs.selection.appRules).toEqual({ "a.exe": "disabled" });
});
