/** B06: History copies through the helper clipboard, never through the renderer clipboard API. */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, payload?: unknown) => Promise<unknown>>(),
}));
vi.mock("electron", () => ({
  app: { isPackaged: true }, shell: {}, globalShortcut: { register: vi.fn(), unregister: vi.fn() },
  ipcMain: { removeHandler: vi.fn(), handle: (name: string, fn: never) => handlers.set(name, fn) },
}));
vi.mock("../../src/main/utils/settings", () => ({
  getSettings: vi.fn(), resetSettings: vi.fn(), subscribeToSettings: vi.fn(), updateInternal: vi.fn(), updateSetting: vi.fn(),
}));
const warn = vi.hoisted(() => vi.fn());
vi.mock("../../src/main/utils/logging", () => ({ logger: { warn, info: warn }, getLogsDirectory: vi.fn() }));
vi.mock("../../src/main/app/lifecycle", () => ({ hideMainWindow: vi.fn(), quitApp: vi.fn(), isAppQuitting: () => false }));
import { setupIpcHandlers, type IpcServices } from "../../src/main/ipc";

const id = "a601bd09-2bfe-4a7c-8614-f4bcd02b1028";
const samples: Record<string, string> = {
  short: "Please review the report.",
  long: "A long paragraph with many words. ".repeat(120).slice(0, 4000),
  multiline: "First line\r\nSecond line\n\n\tIndented fourth line",
  hindi: "कल मीटिंग है, कृपया समय पर आएँ।",
  hinglish: "Kal meeting hai, please time par aa jana.",
  url: "See https://example.test/path?q=1&r=%20#top and mail nobody@example.test",
  emoji: "Done 🎉👩🏽‍💻 family 👨‍👩‍👧‍👦 ✅",
};
function fixture(original: string, result: string) {
  const frame = { url: "file:///app/main/index.html" };
  const contents = { id: 7, mainFrame: frame };
  const window = { isDestroyed: () => false, isFocused: vi.fn(() => true), isVisible: vi.fn(() => true), webContents: contents };
  const clipboard = { text: "the user's own clipboard" };
  const copyText = vi.fn(async (text: string) => { clipboard.text = text; return true; });
  const repo = { getById: vi.fn((key: string) => (key === id ? { id, original_text: original, result_text: result } : null)) };
  setupIpcHandlers(window as unknown as BrowserWindow, {
    voice: {}, ai: { on: vi.fn() }, detection: { on: vi.fn() }, helper: { on: vi.fn(), copyText }, getHistoryRepo: () => repo,
  } as unknown as IpcServices);
  const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  return { window, clipboard, copyText, repo, event, copy: (payload: unknown, sender = event) => handlers.get("history:copy")!(sender, payload) };
}
beforeEach(() => { handlers.clear(); warn.mockClear(); });

describe("history copy", () => {
  it.each(Object.entries(samples))("copies %s text byte for byte, original and result", async (_name, text) => {
    const f = fixture(text, `${text} improved`);
    expect(await f.copy({ id, field: "original" })).toBe(true);
    expect(f.clipboard.text).toBe(text);
    expect(await f.copy({ id, field: "result" })).toBe(true);
    expect(f.clipboard.text).toBe(`${text} improved`);
  });
  it("supports repeated clicks and never logs the text", async () => {
    const f = fixture(samples.hindi, samples.emoji);
    for (let i = 0; i < 5; i++) expect(await f.copy({ id, field: "result" })).toBe(true);
    expect(f.copyText).toHaveBeenCalledTimes(5);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/मीटिंग|🎉/);
  });
  it("reports failure honestly when the clipboard or helper is unavailable or the entry is gone", async () => {
    const f = fixture("a b c", "d e f");
    f.copyText.mockResolvedValueOnce(false);
    expect(await f.copy({ id, field: "result" })).toBe(false);
    f.copyText.mockRejectedValueOnce(new Error("clipboard busy"));
    expect(await f.copy({ id, field: "result" })).toBe(false);
    expect(await f.copy({ id: "b601bd09-2bfe-4a7c-8614-f4bcd02b1028", field: "result" })).toBe(false);
    expect(f.clipboard.text).toBe("the user's own clipboard");
  });
  it("refuses foreign senders, sub-frames, arbitrary text and an unfocused window", async () => {
    const f = fixture("a b c", "d e f");
    await expect(f.copy({ id, field: "result" }, { ...f.event, sender: { ...f.event.sender, id: 8 } } as never)).rejects.toThrow();
    await expect(f.copy({ id, field: "result" }, { ...f.event, senderFrame: { url: "https://evil.test" } } as never)).rejects.toThrow();
    for (const payload of [undefined, "text", { text: "inject me" }, { id, field: "result", text: "x" }, { id, field: "app_name" }, { id: "../x", field: "result" }])
      await expect(f.copy(payload)).rejects.toThrow();
    f.window.isFocused.mockReturnValue(false);
    expect(await f.copy({ id, field: "result" })).toBe(false);
    f.window.isFocused.mockReturnValue(true);
    f.window.isVisible.mockReturnValue(false);
    expect(await f.copy({ id, field: "result" })).toBe(false);
    expect(f.copyText).not.toHaveBeenCalled();
  });
  it("is gated on a real user gesture and leaves no renderer clipboard use behind", () => {
    const preload = readFileSync("src/preload/main.ts", "utf8");
    expect(preload).toMatch(/copy: \(id, field\) =>\s*navigator\.userActivation\.isActive/);
    for (const file of ["history/HistoryScreen.tsx", "selection-debug/SelectionDebugScreen.tsx"])
      expect(readFileSync(`src/renderer/main/screens/${file}`, "utf8")).not.toContain("navigator.clipboard");
  });
});
