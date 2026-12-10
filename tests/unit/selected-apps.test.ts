/** Selected-app restriction: settings boundary and identical main/native policy decisions. */
import { describe, expect, it } from "vitest";
import { PolicyEngine } from "../../src/main/selection/policy-engine";
import {
  SettingsSchema,
  SettingsUpdateSchema,
  applySettingsUpdate,
} from "../../src/shared/settings/settings";
import type { AppMode } from "../../src/shared/types/helper";

describe("selected application restriction", () => {
  it("migrates additively with restriction off", () => {
    const settings = SettingsSchema.parse({
      apps: { globalWritingMode: "shorten" },
      privacy: { keepHistory: false },
    });
    expect(settings.apps).toMatchObject({
      restrictToSelected: false,
      selectedApps: [],
      globalWritingMode: "shorten",
    });
    expect(settings.privacy.keepHistory).toBe(false);
  });
  it("validates executable identities, limits and normalized duplicates at IPC", () => {
    const parsed = SettingsUpdateSchema.parse({
      path: "apps.selectedApps",
      value: [" Notepad.EXE ", "notepad.exe"],
    });
    expect(applySettingsUpdate(SettingsSchema.parse({}), parsed).apps.selectedApps).toEqual(["notepad.exe"]);
    for (const value of [["C:\\notepad.exe"], ["../notepad.exe"], ["notepad"], Array(101).fill("a.exe")])
      expect(SettingsUpdateSchema.safeParse({ path: "apps.selectedApps", value }).success).toBe(false);
    expect(SettingsUpdateSchema.safeParse({ path: "apps.restrictToSelected", value: "true" }).success).toBe(
      false,
    );
  });
  for (const restrictToSelected of [false, true]) {
    for (const selectedApps of [[], ["notepad.exe", "unknown.exe", "cmd.exe"]]) {
      for (const override of ["uia-auto", "clipboard-auto", "hotkey-only", "disabled"] as AppMode[]) {
        it(`main/native agree: restriction=${restrictToSelected}, list=${selectedApps.length}, override=${override}`, () => {
          const policy = new PolicyEngine(
            () => ({ "notepad.exe": override }),
            () => ({ restrictToSelected, selectedApps }),
          );
          const native = policy.helperApps();
          for (const process of ["notepad.exe", "unknown.exe", "cmd.exe", "chrome.exe", "unlisted.exe"]) {
            const expected =
              process === "cmd.exe" || (restrictToSelected && !selectedApps.includes(process))
                ? "disabled"
                : process === "notepad.exe"
                  ? override
                  : "uia-auto";
            expect(policy.resolve(process).mode).toBe(expected);
            expect(native.rules.find((rule) => rule.process === process)?.mode ?? native.defaultMode).toBe(
              expected,
            );
            expect(policy.allowsAutoDetection(process)).toBe(
              expected === "uia-auto" || expected === "clipboard-auto",
            );
          }
        });
      }
    }
  }
  it("applies additions, removal, empty reset and disable immediately without overwriting overrides", () => {
    const apps = { restrictToSelected: true, selectedApps: ["notepad.exe"] };
    const policy = new PolicyEngine(
      () => ({ "notepad.exe": "hotkey-only" }),
      () => apps,
    );
    expect(policy.resolve("notepad.exe").mode).toBe("hotkey-only");
    apps.selectedApps = [];
    expect(policy.resolve("notepad.exe").mode).toBe("disabled");
    apps.selectedApps = ["notepad.exe"];
    expect(policy.resolve("notepad.exe").mode).toBe("hotkey-only");
    apps.restrictToSelected = false;
    expect(policy.resolve("chrome.exe").mode).toBe("uia-auto");
  });
});
