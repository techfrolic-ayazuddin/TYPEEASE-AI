/** Disposable profiles only. Check the persisted result again on a second startup. */
import { beforeEach, afterEach, describe, it, expect } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { emptyProfile, readHistoryProfile, resetExceptHistory } from "../../src/main/storage/history-profile";
import { applySettingsUpdate, DEFAULT_SETTINGS } from "../../src/shared/settings/settings";

describe("history profile initialization", () => {
  let dir: string, file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "typeease-profile-test-"));
    file = join(dir, "settings.json");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  function boot() {
    const profile = readHistoryProfile(dir, emptyProfile(dir));
    writeFileSync(file, JSON.stringify(profile.settings));
    return profile;
  }
  it("suggests seven days only for new profiles, including before directory creation", () => {
    expect(readHistoryProfile(join(dir, "new"), true).settings).toEqual(DEFAULT_SETTINGS);
    const { settings, expire } = boot();
    expect(expire).toBe(false);
    expect(settings.privacy).toEqual({ keepHistory: false, historyRetention: "7d", initialized: true });
    const enabled = applySettingsUpdate(settings, { path: "privacy.keepHistory", value: true });
    writeFileSync(file, JSON.stringify(enabled));
    expect(boot()).toEqual({ settings: enabled, expire: true });
  });
  it.each([true, false])("keeps legacy saving=%s, even if another section is damaged", (keepHistory) => {
    for (const historyRetention of ["forever", "7d", "30d", "90d"]) {
      writeFileSync(
        file,
        JSON.stringify({ version: 1, voice: null, privacy: { keepHistory, historyRetention } }),
      );
      const { settings, expire } = boot();
      expect(expire).toBe(false);
      expect(settings.privacy).toEqual({ keepHistory, historyRetention, initialized: true });
      expect(resetExceptHistory(settings).privacy).toEqual(settings.privacy);
      expect(boot()).toEqual({ settings, expire: true });
    }
  });
  it.each(["typeease.db", "secrets.json", "settings.invalid-old.json", "window-state.json"])(
    "treats %s alone as an existing profile",
    (name) => {
      writeFileSync(join(dir, name), "legacy");
      expect(boot().settings.privacy).toMatchObject({ historyRetention: "forever", reviewRequired: true });
      expect(readFileSync(join(dir, name), "utf8")).toBe("legacy");
    },
  );
  it("checks for late markers even when initially empty", () => {
    writeFileSync(join(dir, "typeease.db"), "old");
    expect(readHistoryProfile(dir, true).settings.privacy.reviewRequired).toBe(true);
  });
  it.each([
    {},
    { privacy: { keepHistory: true } },
    { privacy: { initialized: true, keepHistory: true, historyRetention: "bad" } },
    { privacy: { historyRetention: "90d" } },
  ])("pauses expiry for incomplete profiles %# until reviewed", (raw) => {
    writeFileSync(file, JSON.stringify(raw));
    const { settings } = boot();
    expect(settings.privacy.reviewRequired).toBe(true);
    if ("privacy" in raw && raw.privacy?.keepHistory) expect(settings.privacy.keepHistory).toBe(true);
    if ("privacy" in raw && raw.privacy?.historyRetention === "90d")
      expect(settings.privacy.historyRetention).toBe("90d");
    expect(boot().expire).toBe(false);
    const confirmed = applySettingsUpdate(settings, { path: "privacy.confirmHistory", value: true });
    writeFileSync(file, JSON.stringify(confirmed));
    expect(boot().expire).toBe(true);
  });
  it.each(["{", "null", "[]", "false"])("preserves unreadable input for recovery %#", (raw) => {
    writeFileSync(file, raw);
    expect(boot().settings.privacy).toMatchObject({
      keepHistory: false,
      historyRetention: "forever",
      reviewRequired: true,
    });
    const backup = readdirSync(dir).find((name) => name.startsWith("settings.invalid-"));
    expect(readFileSync(join(dir, backup!), "utf8")).toBe(raw);
    expect(boot().expire).toBe(false);
  });
  it("refuses to overwrite future versions", () => {
    const raw = JSON.stringify({ version: 999 });
    writeFileSync(file, raw);
    expect(boot).toThrow(/newer/);
    expect(readFileSync(file, "utf8")).toBe(raw);
  });
});
