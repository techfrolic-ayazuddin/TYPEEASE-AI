import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { IpcChannels as CH } from "../../src/shared/types/channels";
import { setupIpcHandlers, setupVoiceOverlayIpc, type IpcServices } from "../../src/main/ipc";
import type { PttController } from "../../src/main/voice/ptt-controller";

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, payload?: unknown) => Promise<unknown>>(),
}));
vi.mock("electron", () => ({
  app: { isPackaged: true },
  shell: {},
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
  const voice = { arm: vi.fn(), transcribe: vi.fn(), improve: vi.fn(), cancel: vi.fn(), copy: vi.fn() };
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
    const controller = { state: { phase: "idle" }, report: vi.fn(), copy: vi.fn(), cancel: vi.fn() };
    const win = { webContents: wc, isDestroyed: () => false };
    setupVoiceOverlayIpc(win as unknown as BrowserWindow, frame.url, controller as unknown as PttController);
    const invoke = (
      channel: string,
      payload?: unknown,
      event: unknown = { sender: wc, senderFrame: frame },
    ) => Promise.resolve().then(() => handlers.get(channel)!(event as IpcMainInvokeEvent, payload));
    return { frame, wc, controller, invoke };
  }
  it("rejects other windows, same-URL subframes and navigation", async () => {
    const f = overlay();
    for (const event of [
      { sender: { id: 12, mainFrame: f.frame }, senderFrame: f.frame },
      { sender: f.wc, senderFrame: { ...f.frame } },
      { sender: f.wc, senderFrame: null },
    ]) {
      for (const ch of [CH.PTT_STATE, CH.PTT_COPY, CH.PTT_REPORT, CH.PTT_CANCEL])
        await expect(f.invoke(ch, undefined, event)).rejects.toThrow("rejected");
    }
    f.frame.url = "https://untrusted.example";
    await expect(f.invoke(CH.PTT_STATE)).rejects.toThrow("rejected");
    expect(f.controller.report).not.toHaveBeenCalled();
  });
  it("accepts only strictly shaped session events, never renderer insertion or Copy text", async () => {
    const f = overlay();
    for (const ch of [CH.PTT_COPY, CH.PTT_CANCEL, CH.PTT_STATE])
      await expect(f.invoke(ch, { text: "injected" })).rejects.toThrow();
    await expect(
      f.invoke(CH.PTT_REPORT, {
        type: "listening",
        session: "a601bd09-2bfe-4a7c-8614-f4bcd02b1028",
        text: "injected",
      }),
    ).rejects.toThrow();
    expect(f.controller.copy).not.toHaveBeenCalled();
    await f.invoke(CH.PTT_COPY);
    expect(f.controller.copy).toHaveBeenCalledTimes(1);
    expect(f.controller.copy).toHaveBeenCalledWith();
    await f.invoke(CH.PTT_CANCEL);
    expect(f.controller.cancel).toHaveBeenCalledWith(false);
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
      for (const channel of [CH.VOICE_ARM, CH.VOICE_TRANSCRIBE, CH.VOICE_IMPROVE, CH.VOICE_COPY])
        await expect(f.invoke(channel, f.audio(), event as unknown as IpcMainInvokeEvent)).rejects.toThrow(
          "rejected",
        );
    }
    expect(f.voice.arm).not.toHaveBeenCalled();
    expect(f.voice.copy).not.toHaveBeenCalled();
  });
  it("rejects hidden or unfocused recording and clears rejected transcription bytes", async () => {
    const f = fixture();
    f.window.isFocused.mockReturnValue(false);
    await expect(f.invoke(CH.VOICE_ARM)).rejects.toThrow("Open voice");
    const payload = f.audio();
    expect(await f.invoke(CH.VOICE_TRANSCRIBE, payload)).toMatchObject({ ok: false });
    expect(payload.audio.every((n) => n === 0)).toBe(true);
    f.window.isFocused.mockReturnValue(true);
    f.window.isVisible.mockReturnValue(false);
    await expect(f.invoke(CH.VOICE_ARM)).rejects.toThrow("Open voice");
    expect(f.voice.transcribe).not.toHaveBeenCalled();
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
