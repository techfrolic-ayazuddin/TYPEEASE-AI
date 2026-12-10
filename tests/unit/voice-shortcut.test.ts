import { describe, expect, it } from "vitest";
import {
  approvedVoiceShortcut,
  recordedVoiceShortcut,
  VOICE_SHORTCUTS,
} from "../../src/shared/voice-shortcut";
import { VoiceSettingsSchema } from "../../src/shared/voice";
import { SettingsSchema, applySettingsUpdate, normalizeSettings } from "../../src/shared/settings/settings";

describe("two-key voice preferences", () => {
  it.each(VOICE_SHORTCUTS)("records approved binding %s", (shortcut) => {
    expect(
      recordedVoiceShortcut({
        code: shortcut.split("+")[1],
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      }),
    ).toBe(shortcut);
    expect(shortcut.split("+")).toHaveLength(2);
  });
  it.each([
    "Control+Win",
    "Control+Alt",
    "Alt+Space",
    "Shift+CapsLock",
    "Tab",
    "Control+F12",
    "Control+Alt+P",
  ])("does not offer %s for new configuration", (shortcut) =>
    expect(approvedVoiceShortcut(shortcut)).toBe(false),
  );
  it("rejects third modifiers, AltGr and ordinary typing in capture", () => {
    const event = { code: "Space", ctrlKey: true, altKey: false, shiftKey: false, metaKey: false };
    for (const changed of [
      { altKey: true },
      { shiftKey: true },
      { metaKey: true },
      { ctrlKey: false },
      { code: "KeyA" },
    ])
      expect(recordedVoiceShortcut({ ...event, ...changed })).toBeNull();
  });
  it("retains saved legacy binding until explicit migration and forbids a newly assigned legacy binding", () => {
    const saved = normalizeSettings({ version: 5, voice: { enabled: true, shortcut: "Control+Alt+V" } });
    expect(saved.voice.shortcut).toBe("Control+Alt+V");
    expect(
      applySettingsUpdate(saved, { path: "voice", value: { ...saved.voice, holdMs: 350 } }).voice.shortcut,
    ).toBe("Control+Alt+V");
    const migrated = applySettingsUpdate(saved, {
      path: "voice",
      value: { ...saved.voice, shortcut: "Control+Space" },
    });
    expect(migrated.voice.shortcut).toBe("Control+Space");
    expect(() => applySettingsUpdate(migrated, { path: "voice", value: saved.voice })).toThrow("two-key");
    expect(SettingsSchema.parse({}).voice.enabled).toBe(false);
  });
  it.each([199, 351, 250.5, NaN])("rejects invalid hold threshold %s", (holdMs) =>
    expect(VoiceSettingsSchema.safeParse({ holdMs }).success).toBe(false),
  );
});
