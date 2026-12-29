import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";
import type { VoiceSession } from "../../src/main/voice/voice-session";
import { SettingsSchema } from "../../src/shared/settings/settings";
const electron = vi.hoisted(() => ({
  app: { once: vi.fn() },
  globalShortcut: {
    register: vi.fn<(key: string, callback: () => void) => boolean>(() => true),
    unregister: vi.fn(),
    isRegistered: vi.fn(() => true),
  },
}));
vi.mock("electron", () => electron);
import { installVoiceRuntime } from "../../src/main/voice/voice-runtime";
import type { VoiceDiagnosticTrace } from "../../src/main/voice/hold-diagnostics";

function fixture(focused = true, helper?: Parameters<typeof installVoiceRuntime>[6], trace?: VoiceDiagnosticTrace) {
  vi.clearAllMocks();
  electron.globalShortcut.register.mockReturnValue(true);
  const settings = SettingsSchema.parse({ voice: { enabled: true } });
  const voice = { permissionArmed: vi.fn(() => true), cancel: vi.fn(), suspend: vi.fn(), interrupt: vi.fn() };
  const session = { setPermissionCheckHandler: vi.fn(), setPermissionRequestHandler: vi.fn() };
  const events = new Map<string, () => void>();
  const window = {
    isDestroyed: () => false,
    isVisible: vi.fn(() => true),
    isFocused: vi.fn(() => focused),
    show: vi.fn(),
    focus: vi.fn(),
    on: (event: string, cb: () => void) => events.set(event, cb),
    webContents: { id: 4, getURL: () => "file:///app/main/index.html", send: vi.fn(), session, on: vi.fn() },
  };
  let changed = () => {};
  const unsubscribe = vi.fn();
  const pushToTalk = vi.fn();
  const status = installVoiceRuntime(
    window as unknown as BrowserWindow,
    voice as unknown as VoiceSession,
    () => settings,
    (cb) => {
      changed = () => cb(settings);
      return unsubscribe;
    },
    pushToTalk,
    undefined,
    helper,
    trace,
  );
  const check = session.setPermissionCheckHandler.mock.calls[0][0];
  const request = session.setPermissionRequestHandler.mock.calls[0][0];
  return {
    settings,
    voice,
    window,
    events,
    status,
    check,
    request,
    change: () => changed(),
    unsubscribe,
    pushToTalk,
  };
}
describe("voice microphone permission boundary", () => {
  it("rejects the old callback after re-registering the identical accelerator", () => {
    const f = fixture(false);
    const old = electron.globalShortcut.register.mock.calls[0][1];
    f.window.isFocused.mockReturnValue(true);
    f.change();
    f.window.isFocused.mockReturnValue(false);
    f.change();
    old();
    expect(f.pushToTalk).not.toHaveBeenCalled();
    electron.globalShortcut.register.mock.calls[1][1]();
    expect(f.pushToTalk).toHaveBeenCalledTimes(1);
  });
  it("allows only armed foreground main-window audio", () => {
    const f = fixture();
    const details = { mediaType: "audio", requestingUrl: f.window.webContents.getURL() };
    expect(f.check({ id: 4 }, "media", "file://", details)).toBe(true);
    expect(f.check({ id: 5 }, "media", "file://", details)).toBe(false);
    expect(f.check({ id: 4 }, "notifications", "file://", details)).toBe(false);
    expect(f.check({ id: 4 }, "media", "file://", { ...details, mediaType: "video" })).toBe(false);
    expect(f.check({ id: 4 }, "media", "file://", { ...details, requestingUrl: "https://evil.test" })).toBe(
      false,
    );
    f.voice.permissionArmed.mockReturnValue(false);
    expect(f.check({ id: 4 }, "media", "file://", details)).toBe(false);
    f.voice.permissionArmed.mockReturnValue(true);
    f.window.isFocused.mockReturnValue(false);
    expect(f.check({ id: 4 }, "media", "file://", details)).toBe(false);
  });
  it("rejects subframes, video+audio and other permission requests", () => {
    const f = fixture(),
      cb = vi.fn();
    const d = { isMainFrame: true, mediaTypes: ["audio"], requestingUrl: f.window.webContents.getURL() };
    f.request({ id: 4 }, "media", cb, d);
    expect(cb).toHaveBeenLastCalledWith(true);
    f.request({ id: 4 }, "media", cb, { ...d, isMainFrame: false });
    expect(cb).toHaveBeenLastCalledWith(false);
    f.request({ id: 4 }, "media", cb, { ...d, mediaTypes: ["audio", "video"] });
    expect(cb).toHaveBeenLastCalledWith(false);
    f.request({ id: 4 }, "geolocation", cb, d);
    expect(cb).toHaveBeenLastCalledWith(false);
  });
  it("focus loss ends capture without wiping it, and quitting wipes it", () => {
    const f = fixture();
    f.events.get("blur")!();
    f.events.get("hide")!();
    expect(f.voice.interrupt).toHaveBeenCalledTimes(2);
    expect(f.voice.suspend).not.toHaveBeenCalled();
    expect(f.window.webContents.send.mock.calls).toEqual([["voice:suspend", "focus"], ["voice:suspend", "focus"]]);
    electron.app.once.mock.calls.find(([event]) => event === "before-quit")![1]();
    expect(f.voice.suspend).toHaveBeenCalledOnce();
    expect(f.window.webContents.send).toHaveBeenLastCalledWith("voice:suspend", "discard");
  });
});
describe("voice shortcut lifecycle", () => {
  it("arms the first shortcut only after helper readiness and rejects a queued callback on disconnect", () => {
    let ready = false;
    let refresh = () => {};
    const f = fixture(false, {
      ready: () => ready,
      subscribe(cb) { refresh = cb; return () => {}; },
    });
    expect(f.status()).toBe("Starting…");
    expect(electron.globalShortcut.register).not.toHaveBeenCalled();
    ready = true;
    refresh();
    refresh();
    expect(electron.globalShortcut.register).toHaveBeenCalledTimes(1);
    const callback = electron.globalShortcut.register.mock.calls[0][1];
    callback();
    ready = false;
    refresh();
    callback();
    expect(f.pushToTalk).toHaveBeenCalledOnce();
    expect(f.status()).toBe("Starting…");
    expect(electron.globalShortcut.unregister).toHaveBeenCalledWith("Control+Space");
  });
  it("activates only background push-to-talk and unregisters when disabled or quitting", () => {
    const f = fixture(false);
    expect(f.status()).toBe("Active");
    expect(electron.globalShortcut.register.mock.calls[0][0]).toBe("Control+Space");
    const callback = electron.globalShortcut.register.mock.calls[0][1] as unknown as () => void;
    f.window.isFocused.mockReturnValue(false);
    callback();
    expect(f.pushToTalk).toHaveBeenCalledOnce();
    expect(f.window.show).not.toHaveBeenCalled();
    expect(f.window.focus).not.toHaveBeenCalled();
    expect(f.window.webContents.send).not.toHaveBeenCalledWith("voice:open");
    expect(f.voice.permissionArmed).not.toHaveBeenCalled();
    f.settings.voice.enabled = false;
    f.change();
    expect(f.status()).toBe("Off");
    expect(electron.globalShortcut.unregister).toHaveBeenCalledWith("Control+Space");
    const quit = electron.app.once.mock.calls[0][1];
    quit();
    expect(f.unsubscribe).toHaveBeenCalled();
  });
  it("traces callbacks before guards and captures registration failure with no callback", () => {
    const trace = vi.fn();
    const f = fixture(false, undefined, trace);
    expect(trace).toHaveBeenCalledWith("voice-enabled", "enabled");
    expect(trace).toHaveBeenCalledWith("shortcut-registration", "registered");
    f.window.isFocused.mockReturnValue(true);
    electron.globalShortcut.register.mock.calls[0][1]();
    expect(trace).toHaveBeenCalledWith("shortcut-callback", undefined, { callback: 1 });
    expect(trace).toHaveBeenCalledWith("activation-guard", "window-focused", { callback: 1 });
    expect(f.pushToTalk).not.toHaveBeenCalled();
    trace.mockClear();
    f.window.isFocused.mockReturnValue(false);
    electron.globalShortcut.register.mockReturnValue(false);
    f.settings.voice.shortcut = "Control+Alt+B";
    f.change();
    expect(trace).toHaveBeenLastCalledWith("shortcut-registration", "unavailable");
    expect(trace.mock.calls.some(([step]) => step === "shortcut-callback")).toBe(false);
  });
  it("reports conflicts without changing the selection shortcut", () => {
    const f = fixture(false);
    electron.globalShortcut.register.mockReturnValue(false);
    f.settings.voice.shortcut = "Control+Alt+B";
    f.change();
    expect(f.status()).toContain("already uses this shortcut");
    expect(electron.globalShortcut.unregister).not.toHaveBeenCalledWith("Control+Alt+Space");
  });
});

it("releases the global binding while configuring and restores it on blur", () => {
  const f = fixture(false);
  f.window.isFocused.mockReturnValue(true);
  f.events.get("focus")!();
  expect(f.status()).toContain("Paused");
  expect(electron.globalShortcut.unregister).toHaveBeenCalledWith("Control+Space");
  electron.globalShortcut.register.mockClear();
  f.window.isFocused.mockReturnValue(false);
  f.events.get("blur")!();
  expect(electron.globalShortcut.register).toHaveBeenCalledOnce();
  expect(f.status()).toBe("Active");
});

it("routes independent bindings and ignores a removed hands-free callback", () => {
  const f = fixture(false);
  const calls = electron.globalShortcut.register.mock.calls;
  f.settings.voice.handsFreeShortcut = "Control+Shift+H";
  f.change();
  expect(calls.map(([key]) => key)).toEqual(["Control+Space", "Control+Shift+H"]);
  calls[1][1]();
  expect(f.pushToTalk).toHaveBeenCalledWith(undefined, true);
  f.settings.voice.handsFreeShortcut = "";
  f.change();
  expect(electron.globalShortcut.unregister).toHaveBeenCalledWith("Control+Shift+H");
  calls[1][1]();
  expect(f.pushToTalk).toHaveBeenCalledTimes(1);
  calls[0][1]();
  expect(f.pushToTalk).toHaveBeenLastCalledWith(undefined);
});
