import { describe, expect, it } from "vitest";
import {
  DEFAULT_CAPTURE_SHORTCUT,
  recordedCaptureShortcut,
  validateCaptureShortcut,
} from "../../src/shared/capture-shortcut";
import { applySettingsUpdate, DEFAULT_SETTINGS, normalizeSettings } from "../../src/shared/settings/settings";

describe("capture shortcut", () => {
  it("records supported keys in native registration order", () => {
    const event = {
      key: "m", code: "KeyM", ctrlKey: true, altKey: true, shiftKey: false, metaKey: false,
      getModifierState: () => false,
    };
    expect(recordedCaptureShortcut(event, "")).toEqual({ ok: true, accelerator: "Ctrl+Alt+M" });
    expect(recordedCaptureShortcut({ ...event, key: "!", code: "Digit1", shiftKey: true }, ""))
      .toEqual({ ok: true, accelerator: "Ctrl+Alt+Shift+1" });
    expect(recordedCaptureShortcut({ ...event, getModifierState: () => true }, ""))
      .toMatchObject({ ok: false, message: expect.stringContaining("AltGr") });
  });

  it.each(["Space", "Shift+F8", "Ctrl++", "Ctrl+Ctrl+F10", "Ctrl+NumLock", "Ctrl+F25"])(
    "rejects unsupported combination %s",
    (value) => expect(validateCaptureShortcut(value)).toMatchObject({ ok: false }),
  );

  it.each(["Alt+Space", "Alt+F4", "Win+K", "Ctrl+F12", "Ctrl+Alt+Delete"])(
    "identifies Windows shortcut %s",
    (value) => expect(validateCaptureShortcut(value))
      .toMatchObject({ ok: false, message: expect.stringContaining("Windows") }),
  );

  it.each(["Ctrl+C", "Ctrl+V", "Ctrl+Shift+V"])("protects text editing shortcut %s", (value) => {
    expect(validateCaptureShortcut(value)).toMatchObject({ ok: false, message: expect.stringContaining("text editing") });
  });

  it("compares normalized capture and voice shortcuts, including legacy voice preferences", () => {
    expect(validateCaptureShortcut(" alt + control + p ", "Control+Alt+P"))
      .toMatchObject({ ok: false, message: expect.stringContaining("Push-to-Talk") });
    expect(validateCaptureShortcut("ctrl+f9", "Control+F9")).toMatchObject({ ok: false });
    expect(validateCaptureShortcut("Ctrl+Alt+F9", "Control+F9")).toEqual({ ok: true, accelerator: "Ctrl+Alt+F9" });
  });

  it("defaults old or malformed settings and restores a valid saved combination", () => {
    expect(normalizeSettings({ selection: { hotkeyEnabled: false } }).selection)
      .toMatchObject({ hotkeyEnabled: false, captureShortcut: DEFAULT_CAPTURE_SHORTCUT });
    expect(normalizeSettings({ selection: { captureShortcut: "Alt+F4" } }).selection.captureShortcut)
      .toBe(DEFAULT_CAPTURE_SHORTCUT);
    const settings = normalizeSettings({ selection: { captureShortcut: "shift+ctrl+f11" } });
    expect(normalizeSettings(JSON.parse(JSON.stringify(settings))).selection.captureShortcut).toBe("Ctrl+Shift+F11");
  });

  it("prevents moving Push-to-Talk onto the configured capture shortcut", () => {
    const settings = normalizeSettings({ selection: { captureShortcut: "Ctrl+F9" } });
    expect(() => applySettingsUpdate(settings, {
      path: "voice", value: { ...settings.voice, shortcut: "Control+F9" },
    })).toThrow("already assigned to Capture selected text");
    expect(applySettingsUpdate(settings, {
      path: "voice", value: { ...settings.voice, shortcut: "Control+F10" },
    }).voice).toEqual({ ...DEFAULT_SETTINGS.voice, shortcut: "Control+F10" });
  });
});
