import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { IpcChannels as CH } from "../../src/shared/types/channels";
import { setupIpcHandlers, setupVoiceOverlayIpc, type IpcServices } from "../../src/main/ipc";
import type { PttController } from "../../src/main/voice/ptt-controller";

import { globalShortcut } from "electron";
import { getSettings, updateSetting } from "../../src/main/utils/settings";
import { SettingsSchema } from "../../src/shared/settings/settings";

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, payload?: unknown) => Promise<unknown>>(),
}));
vi.mock("electron", () => ({
  app: { isPackaged: true },
  shell: {},
  globalShortcut: { register: vi.fn(), unregister: vi.fn() },
  ipcMain: {
    removeHandler: vi.fn(),
    handle: (name: string, fn: typeof handlers extends Map<string, infer V> ? V : never) =>
      handlers.set(name, fn),
  },
}));
vi.mock("../../src/main/utils/settings", () => ({
  getSettings: vi.fn(),
  resetSettings: vi.fn(),
  subscribeToSettings: vi.fn(),
  updateInternal: vi.fn(),
  updateSetting: vi.fn(),
}));
vi.mock("../../src/main/utils/logging", () => ({
  logger: { warn: vi.fn(), info: vi.fn() },
  getLogsDirectory: vi.fn(),
}));
vi.mock("../../src/main/app/lifecycle", () => ({ hideMainWindow: vi.fn(), quitApp: vi.fn(), isAppQuitting: () => false }));

function fixture() {
  const frame = { url: "file:///app/main/index.html" };
  const contents = { id: 7, mainFrame: frame };
  const window = {
    isDestroyed: () => false,
    isFocused: vi.fn(() => true),
    isVisible: vi.fn(() => true),
    webContents: contents,
  };
  const voice = {
    arm: vi.fn(), transcribe: vi.fn(), improve: vi.fn(), cancel: vi.fn(), copy: vi.fn(),
    keep: vi.fn(() => ({ ok: false, error: "Recording stopped." })), retry: vi.fn(), recovery: undefined,
  };
  const services = {
    voice,
    voiceShortcutStatus: () => "Disabled",
    ai: { on: vi.fn() },
    detection: { on: vi.fn() },
    helper: { on: vi.fn() },
    startupStatus: vi.fn(() => ({ supported: false, enabled: false, message: "QA" })),
    updateState: vi.fn(() => ({ phase: "disabled", message: "QA" })),
    updateAction: vi.fn(async () => ({ phase: "disabled", message: "QA" })),
  };
  setupIpcHandlers(window as unknown as BrowserWindow, services as unknown as IpcServices);
  const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  const invoke = (channel: string, payload?: unknown, sender = event) =>
    handlers.get(channel)!(sender, payload);
  const audio = () => ({
    session: "a601bd09-2bfe-4a7c-8614-f4bcd02b1028",
    audio: new Uint8Array(64).fill(1),
    duration: 500,
  });
  return { voice, window, event, invoke, audio, services };
}
beforeEach(() => handlers.clear());
describe("distribution IPC", () => {
  it("only accepts enumerated actions from the trusted main frame", async () => {
    const f = fixture();
    for (const payload of [{ action: "install", path: "untrusted.exe" }, "https://untrusted.example", null, "restart"]) {
      await expect(f.invoke(CH.UPDATE_ACTION, payload)).rejects.toThrow();
    }
    await expect(f.invoke(CH.UPDATE_ACTION, "check", { ...f.event, senderFrame: { ...f.event.senderFrame } } as IpcMainInvokeEvent)).rejects.toThrow();
    expect(f.services.updateAction).not.toHaveBeenCalled();
    await f.invoke(CH.UPDATE_ACTION, "check"); expect(f.services.updateAction).toHaveBeenCalledWith("check");
    await expect(f.invoke(CH.UPDATE_STATE, { url: "untrusted" })).rejects.toThrow();
    await expect(f.invoke(CH.STARTUP_STATUS, true)).rejects.toThrow();
  });
});
describe("isolated voice overlay IPC", () => {
  function overlay() {
    const frame = { url: "file:///app/voice/index.html" };
    const wc = { id: 12, mainFrame: frame };
    const controller = { state: { phase: "idle", session: "a601bd09-2bfe-4a7c-8614-f4bcd02b1028" }, report: vi.fn(), stop: vi.fn(), reveal: vi.fn(), copy: vi.fn(), cancel: vi.fn() };
    const win = { webContents: wc, isDestroyed: () => false };
    setupVoiceOverlayIpc(win as unknown as BrowserWindow, frame.url, controller as unknown as PttController);
    const invoke = (
      channel: string,
      payload?: unknown,
      event: unknown = { sender: wc, senderFrame: frame },
    ) => Promise.resolve().then(() => handlers.get(channel)!(event as IpcMainInvokeEvent, payload));
    return { frame, wc, controller, invoke };
  }
  it("redacts state and binds original Copy and Reveal to the trusted review session", async () => {
    const f = overlay();
    Object.assign(f.controller.state, { phase: "review", text: "private" });
    expect(JSON.stringify(await f.invoke(CH.PTT_STATE))).not.toContain("private");
    await f.invoke(CH.PTT_REVEAL, f.controller.state.session);
    expect(f.controller.reveal).toHaveBeenCalledTimes(1);
    expect(f.controller.copy).not.toHaveBeenCalled();
    await f.invoke(CH.PTT_COPY_ORIGINAL, f.controller.state.session);
    expect(f.controller.copy).toHaveBeenCalledWith(true);
  });
  it("refuses stale or missing session identity on overlay actions", async () => {
    const f = overlay();
    for (const channel of [CH.PTT_COPY, CH.PTT_COPY_ORIGINAL, CH.PTT_REVEAL, CH.PTT_LOCK, CH.PTT_STOP, CH.PTT_CANCEL]) {
      for (const payload of [undefined, "", "ca771dfa-e1d6-4baa-8ca1-78c6928344d6"])
        await expect(f.invoke(channel, payload)).rejects.toThrow("rejected");
    }
    expect(f.controller.cancel).not.toHaveBeenCalled();
    expect(f.controller.copy).not.toHaveBeenCalled();
  });
  it("rejects other windows, same-URL subframes and navigation", async () => {
    const f = overlay();
    for (const event of [
      { sender: { id: 12, mainFrame: f.frame }, senderFrame: f.frame },
      { sender: f.wc, senderFrame: { ...f.frame } },
      { sender: f.wc, senderFrame: null },
    ]) {
      for (const ch of [CH.PTT_RECOVER, CH.PTT_STATE, CH.PTT_COPY, CH.PTT_REVEAL, CH.PTT_COPY_ORIGINAL, CH.PTT_REPORT, CH.PTT_LOCK, CH.PTT_STOP, CH.PTT_CANCEL])
        await expect(f.invoke(ch, undefined, event)).rejects.toThrow("rejected");
    }
    f.frame.url = "https://untrusted.example";
    await expect(f.invoke(CH.PTT_STATE)).rejects.toThrow("rejected");
    expect(f.controller.report).not.toHaveBeenCalled();
  });
  it("accepts only strictly shaped session events, never renderer insertion or Copy text", async () => {
    const f = overlay();
    for (const ch of [CH.PTT_COPY, CH.PTT_LOCK, CH.PTT_STOP, CH.PTT_CANCEL, CH.PTT_STATE])
      await expect(f.invoke(ch, { text: "injected" })).rejects.toThrow();
    await expect(
      f.invoke(CH.PTT_REPORT, {
        type: "listening",
        session: "a601bd09-2bfe-4a7c-8614-f4bcd02b1028",
        text: "injected",
      }),
    ).rejects.toThrow();
    expect(f.controller.copy).not.toHaveBeenCalled();
    await f.invoke(CH.PTT_COPY, f.controller.state.session);
    expect(f.controller.copy).toHaveBeenCalledTimes(1);
    expect(f.controller.copy).toHaveBeenCalledWith();
    await f.invoke(CH.PTT_STOP, f.controller.state.session);
    expect(f.controller.stop).toHaveBeenCalledWith(f.controller.state.session);
    await f.invoke(CH.PTT_CANCEL, f.controller.state.session);
    expect(f.controller.cancel).toHaveBeenCalledWith(false, "", "overlay-cancel");
  });
});
describe("voice IPC trust boundary", () => {
  it("rejects auxiliary senders, subframes and untrusted URLs before recording or Copy", async () => {
    const f = fixture();
    const untrustedFrame = { url: "https://untrusted.example" };
    for (const event of [
      { ...f.event, sender: { ...f.event.sender, id: 8 } },
      { ...f.event, senderFrame: { url: "file:///app/main/index.html" } },
      { sender: { ...f.event.sender, mainFrame: untrustedFrame }, senderFrame: untrustedFrame },
      { ...f.event, senderFrame: null },
    ]) {
      for (const channel of [CH.VOICE_ARM, CH.VOICE_TRANSCRIBE, CH.VOICE_RETRY, CH.VOICE_RECOVERY, CH.VOICE_IMPROVE, CH.VOICE_COPY])
        await expect(f.invoke(channel, f.audio(), event as unknown as IpcMainInvokeEvent)).rejects.toThrow(
          "rejected",
        );
    }
    expect(f.voice.arm).not.toHaveBeenCalled();
    expect(f.voice.copy).not.toHaveBeenCalled();
    expect(f.voice.keep).not.toHaveBeenCalled();
    expect(f.voice.retry).not.toHaveBeenCalled();
  });
  it("rejects hidden or unfocused recording, and holds a finished clip instead of sending it", async () => {
    const f = fixture();
    f.window.isFocused.mockReturnValue(false);
    await expect(f.invoke(CH.VOICE_ARM)).rejects.toThrow("Open voice");
    const payload = f.audio();
    expect(await f.invoke(CH.VOICE_TRANSCRIBE, payload)).toMatchObject({ ok: false });
    expect(f.voice.keep).toHaveBeenCalledExactlyOnceWith(payload);
    const retry = { session: payload.session, confirmCharge: true };
    expect(await f.invoke(CH.VOICE_RETRY, retry)).toMatchObject({ ok: false });
    expect(f.voice.retry).not.toHaveBeenCalled();
    f.window.isFocused.mockReturnValue(true);
    f.window.isVisible.mockReturnValue(false);
    await expect(f.invoke(CH.VOICE_ARM)).rejects.toThrow("Open voice");
    expect(f.voice.transcribe).not.toHaveBeenCalled();
    f.window.isVisible.mockReturnValue(true);
    await f.invoke(CH.VOICE_RETRY, retry);
    expect(f.voice.retry).toHaveBeenCalledExactlyOnceWith(payload.session, true);
    for (const bad of [{ ...retry, audio: payload.audio }, { session: "other", confirmCharge: true }, { session: payload.session }])
      await expect(f.invoke(CH.VOICE_RETRY, bad)).rejects.toThrow();
    expect(f.voice.retry).toHaveBeenCalledOnce();
  });
  it("rejects malformed audio, instructions and renderer-supplied Copy text", async () => {
    const f = fixture();
    expect(
      await f.invoke(CH.VOICE_TRANSCRIBE, { ...f.audio(), endpoint: "https://untrusted.example" }),
    ).toMatchObject({ ok: false });
    expect(
      await f.invoke(CH.VOICE_IMPROVE, {
        session: f.audio().session,
        mode: "custom",
        instruction: "x".repeat(2001),
        output: "preserve",
      }),
    ).toMatchObject({ ok: false });
    expect(await f.invoke(CH.VOICE_COPY, { text: "unreviewed renderer text" })).toBe(false);
    expect(f.voice.transcribe).not.toHaveBeenCalled();
    expect(f.voice.improve).not.toHaveBeenCalled();
    expect(f.voice.copy).not.toHaveBeenCalled();
    await f.invoke(CH.VOICE_COPY, "original");
    expect(f.voice.copy).toHaveBeenCalledTimes(1);
    expect(f.voice.copy).toHaveBeenCalledWith("original");
  });
});

describe("voice shortcut Save", () => {
  it.each(["shortcut", "handsFreeShortcut"] as const)("preserves %s on Windows registration failures", async field => {
    const f = fixture();
    const saved = SettingsSchema.parse({ voice: { enabled: true, handsFreeShortcut: "Control+F9" } });
    vi.mocked(getSettings).mockReturnValue(saved);
    vi.mocked(updateSetting).mockClear();
    const update = { path: "voice", value: { ...saved.voice, [field]: "Control+F10" } };
    vi.mocked(globalShortcut.register).mockReturnValueOnce(false).mockImplementationOnce(() => { throw Error(); });
    for (let attempt = 0; attempt < 2; attempt++)
      await expect(Promise.resolve().then(() => f.invoke(CH.SETTINGS_SET, update))).rejects.toThrow("unavailable");
    expect(updateSetting).not.toHaveBeenCalled();
    expect(saved.voice.shortcut).toBe("Control+Space");
    expect(saved.voice.handsFreeShortcut).toBe("Control+F9");
    vi.mocked(globalShortcut.register).mockReturnValueOnce(true);
    await f.invoke(CH.SETTINGS_SET, update);
    expect(globalShortcut.unregister).toHaveBeenCalledWith("Control+F10");
    expect(updateSetting).toHaveBeenCalledWith(update);
    expect(f.voice.arm).not.toHaveBeenCalled();
  });
});
