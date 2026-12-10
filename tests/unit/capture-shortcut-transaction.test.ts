import { describe, expect, it, vi } from "vitest";
import { HelperSupervisor } from "../../src/main/helper/helper-supervisor";
import { HelperMethods, type HelperConfig } from "../../src/main/helper/protocol";
import { DEFAULT_CAPTURE_SHORTCUT } from "../../src/shared/capture-shortcut";

vi.mock("electron", () => ({ app: {} }));
vi.mock("../../src/main/utils/logging", () => ({ logger: { warn: vi.fn() } }));

const next = "Ctrl+Alt+F8";
function makeSupervisor(enabled = true) {
  const config: HelperConfig = {
    hotkey: { enabled, accelerator: DEFAULT_CAPTURE_SHORTCUT },
    selection: { strategy: "auto" },
    autoDetect: { enabled: false },
    apps: { defaultMode: "uia-auto", rules: [] },
    detection: { minLength: 2, maxLength: 4000, settleDelayMs: 250, includePreview: false },
  };
  const supervisor = new HelperSupervisor(config);
  const request = vi.fn();
  const working = { enabled, accelerator: DEFAULT_CAPTURE_SHORTCUT, registered: enabled, errorCode: null, error: null };
  Object.assign(supervisor, {
    rpc: { request },
    current: { ...supervisor.status, state: "connected", hotkey: working },
  });
  return { supervisor, config, request, working };
}

describe("saving capture shortcuts", () => {
  it("keeps working settings and status when Windows refuses the candidate", async () => {
    const { supervisor, request, working } = makeSupervisor();
    request.mockResolvedValue({ ...working, accelerator: next, registered: false, error: "Already in use" });
    const commit = vi.fn();

    expect(await supervisor.changeCaptureShortcut(next, commit)).toBe("Already in use");
    expect(request).toHaveBeenCalledWith(HelperMethods.CAPTURE_HOTKEY, { accelerator: next, probe: false }, expect.anything(), 4000);
    expect(supervisor.status.hotkey).toEqual(working);
    expect(commit).not.toHaveBeenCalled();
  });

  it("commits and publishes confirmed shortcuts immediately", async () => {
    const { supervisor, request, working } = makeSupervisor();
    const accepted = { ...working, accelerator: next };
    request.mockResolvedValue(accepted);
    const commit = vi.fn();

    expect(await supervisor.changeCaptureShortcut(next, commit)).toBeNull();
    expect(commit).toHaveBeenCalledOnce();
    expect(supervisor.status.hotkey).toEqual(accepted);
  });

  it("checks registration while capture is disabled without activating it", async () => {
    const { supervisor, request, working } = makeSupervisor(false);
    request.mockResolvedValue({ ...working, accelerator: next, enabled: true, registered: true });
    const commit = vi.fn();

    expect(await supervisor.changeCaptureShortcut(next, commit)).toBeNull();
    expect(request).toHaveBeenCalledWith(HelperMethods.CAPTURE_HOTKEY, { accelerator: next, probe: true }, expect.anything(), 4000);
    expect(supervisor.status.hotkey?.registered).toBe(false);
    expect(commit).toHaveBeenCalledOnce();
  });

  it("restores the previously configured shortcut if the settings commit fails", async () => {
    const { supervisor, request, working, config } = makeSupervisor();
    request
      .mockResolvedValueOnce({ ...working, accelerator: next })
      .mockResolvedValueOnce({ hotkey: working, autoDetect: { enabled: false, active: false, error: null }, strategy: "auto" });

    expect(await supervisor.changeCaptureShortcut(next, () => { throw new Error("Write failed"); }))
      .toContain("could not be saved");
    expect(request).toHaveBeenLastCalledWith(HelperMethods.CONFIG_UPDATE, config, expect.anything(), 4000);
    expect(supervisor.status.hotkey).toEqual(working);
  });
});
