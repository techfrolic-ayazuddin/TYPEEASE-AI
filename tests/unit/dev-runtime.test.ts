/** Startup ordering, pinned-runtime verification and child-only environment cleanup. */
import { describe, expect, it, vi } from "vitest";

const script = "../../scripts/dev.mjs";
const { developmentEnvironment, prepareElectron } = await import(script);

function dependencies() {
  return {
    load: vi.fn((id: string) => id === "electron" ? "C:/runtime/electron.exe" : { version: "45.6.1" }),
    exists: vi.fn(() => true),
    read: vi.fn(() => "v45.6.1\n"),
    probe: vi.fn(() => ({ status: 0, stdout: "45.6.1\n" })),
    env: { ELECTRON_RUN_AS_NODE: "1", TYPEEASE_USER_DATA_DIR: "test-profile" },
  };
}

describe("development runtime", () => {
  it("loads Electron before checking the installed binary, invoking its lazy installer", () => {
    const deps = dependencies();
    prepareElectron(deps);
    expect(deps.load.mock.calls).toEqual([["electron"], ["electron/package.json"]]);
    expect(deps.load.mock.invocationCallOrder[0]).toBeLessThan(deps.exists.mock.invocationCallOrder[0]);
    expect(deps.probe.mock.calls[0]).toEqual([
      "C:/runtime/electron.exe", ["-p", "process.versions.electron"],
      expect.objectContaining({ env: deps.env, timeout: 15000 }),
    ]);
  });
  it("clears Node mode only from the development child and retains profile/inspector options", () => {
    const env = { ELECTRON_RUN_AS_NODE: "1", V8_INSPECTOR_BRK_PORT: "19674", TYPEEASE_USER_DATA_DIR: "test" };
    expect(developmentEnvironment(env)).toEqual({ V8_INSPECTOR_BRK_PORT: "19674", TYPEEASE_USER_DATA_DIR: "test" });
    expect(env.ELECTRON_RUN_AS_NODE).toBe("1");
  });
  it.each(["ELECTRON_EXEC_PATH", "ELECTRON_OVERRIDE_DIST_PATH"])("rejects unverified %s overrides", key => {
    const deps = dependencies();
    expect(() => prepareElectron({ ...deps, env: { [key]: "other-runtime" } })).toThrow("pinned Electron");
    expect(deps.load).not.toHaveBeenCalled();
  });
  it("propagates official installer failure without fabricating path.txt", () => {
    const deps = dependencies();
    deps.load.mockImplementation(() => { throw Error("official installer failed"); });
    expect(() => prepareElectron(deps)).toThrow("official installer failed");
    expect(deps.probe).not.toHaveBeenCalled();
  });
  it("rejects a missing binary", () => {
    const deps = dependencies(); deps.exists.mockReturnValue(false);
    expect(() => prepareElectron(deps)).toThrow("binary is missing");
  });
  it("rejects a stale extracted binary", () => {
    const deps = dependencies(); deps.read.mockReturnValue("v44.0.0");
    expect(() => prepareElectron(deps)).toThrow("differs from pinned");
    expect(deps.probe).not.toHaveBeenCalled();
  });
  it("rejects an executable that cannot run as the pinned Electron", () => {
    const deps = dependencies(); deps.probe.mockReturnValue({ status: 1, stdout: "" });
    expect(() => prepareElectron(deps)).toThrow("failed its runtime check");
  });
});
