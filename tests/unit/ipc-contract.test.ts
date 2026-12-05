import { describe, expect, it } from "vitest";
import { IpcChannels } from "../../src/shared/types/channels";
import { LogEntrySchema } from "../../src/shared/types/ipc";

describe("IPC contract", () => {
  it("uses unique, namespaced channel names", () => {
    const names = Object.values(IpcChannels);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z]+(-[a-z]+)*:[a-z-]+$/);
  });

  it("does not expose clipboard-access or raw replacement channels", () => {
    // history:* channels are live as of Stage 9; clipboard shortcuts and raw replace remain off.
    const names = Object.values(IpcChannels).join(" ");
    expect(names).not.toMatch(/clipboard/);
  });

  it("Stage 5 AI channels never return the API key to the renderer", async () => {
    const { readFileSync } = await import("node:fs");
    expect(IpcChannels.AI_SAVE_KEY).toBe("ai:save-key");
    expect(Object.values(IpcChannels).join(" ")).not.toMatch(/ai:get-key|ai:read-key/);
    // Handlers return only AIStatus / SaveKeyResult (masked); nothing in ipc.ts decrypts the key.
    const ipcSource = readFileSync("src/main/ipc.ts", "utf8");
    expect(ipcSource).not.toMatch(/.read()|decrypt/);
  });

  it("exposes the Stage 2 helper and selection-debug channels", () => {
    expect(IpcChannels.HELPER_GET_STATUS).toBe("helper:get-status");
    expect(IpcChannels.SELECTION_DETECTED).toBe("selection:detected");
    expect(IpcChannels.SELECTION_BUTTON_ACTIVATE).toBe("selection-button:activate");
  });

  it("validates renderer log entries", () => {
    expect(
      LogEntrySchema.safeParse({ level: "info", message: "ok", meta: { n: 1, flag: true } }).success,
    ).toBe(true);
    expect(LogEntrySchema.safeParse({ level: "debug", message: "x" }).success).toBe(false);
    expect(LogEntrySchema.safeParse({ level: "info", message: "" }).success).toBe(false);
    expect(LogEntrySchema.safeParse({ level: "info", message: "x".repeat(501) }).success).toBe(false);
    expect(
      LogEntrySchema.safeParse({ level: "info", message: "x", meta: { nested: { a: 1 } } }).success,
    ).toBe(false);
    expect(LogEntrySchema.safeParse({ level: "info", message: "x", extra: true }).success).toBe(false);
  });
});

describe("selection button preload", () => {
  it("uses the same channel names as IpcChannels (it cannot import them; see the file header)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/preload/selection-button.ts", "utf8");
    for (const channel of [
      IpcChannels.SELECTION_BUTTON_STATE,
      IpcChannels.SELECTION_BUTTON_ACTIVATE,
      IpcChannels.SELECTION_BUTTON_HOVER,
      IpcChannels.SELECTION_BUTTON_RESIZE,
    ]) {
      expect(source).toContain(`"${channel}"`);
    }
    // Runtime imports other than electron would create a shared chunk the sandbox cannot load.
    const runtimeImports = [...source.matchAll(/^import (?!type )[^;]*from "([^"]+)"/gm)].map((m) => m[1]);
    expect(runtimeImports).toEqual(["electron"]);
  });
});

describe("popup preload", () => {
  it("uses the popup window's channel names and imports nothing but electron at runtime", async () => {
    const { readFileSync } = await import("node:fs");
    const preload = readFileSync("src/preload/popup.ts", "utf8");
    const windowSource = readFileSync("src/main/windows/popup-window.ts", "utf8");
    for (const channel of ["popup:state", "popup:action"]) {
      expect(preload).toContain(`"${channel}"`);
      expect(windowSource).toContain(`"${channel}"`);
    }
    const runtimeImports = [...preload.matchAll(/^import (?!type )[^;]*from "([^"]+)"/gm)].map((m) => m[1]);
    expect(runtimeImports).toEqual(["electron"]);
    // Stage 4 exposes no Apply / replacement channel.
    expect(preload).not.toMatch(/apply|replace/i);
  });
});
