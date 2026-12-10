import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { SettingsSchema } from "../../src/shared/settings/settings";
import type { SelectionDetected } from "../../src/shared/types/helper";
import { PolicyEngine } from "../../src/main/selection/policy-engine";

vi.mock("electron", () => ({ app: { isPackaged: true } }));
vi.mock("../../src/main/utils/logging", () => ({
  logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));
import {
  SelectionCoordinator,
  type SelectionCoordinatorOptions,
} from "../../src/main/selection/selection-coordinator";

const capture: SelectionDetected = {
  captureId: 1,
  status: "ok",
  trigger: "button",
  text: "synthetic selection",
  textLength: 19,
  method: "uia",
  isEditable: true,
  latencyMs: 1,
  timestamp: "synthetic",
  app: { processName: "notepad.exe", processId: 42, windowHandle: "7", windowClass: "Edit" },
};
function fixture() {
  const settings = SettingsSchema.parse({
    apps: { restrictToSelected: true, selectedApps: ["notepad.exe"] },
  });
  let complete!: (value: SelectionDetected) => void;
  const helper = Object.assign(new EventEmitter(), {
    capture: vi.fn(
      () =>
        new Promise<SelectionDetected>((resolve) => {
          complete = resolve;
        }),
    ),
  });
  const button = { setState: vi.fn(), hide: vi.fn(), handlePointerDown: vi.fn() };
  const popup = {
    open: vi.fn(),
    openError: vi.fn(),
    handlePointerDown: vi.fn(),
    handleForegroundChange: vi.fn(),
  };
  const options = {
    helper,
    button,
    popup,
    getSettings: () => settings,
    onAppSeen: vi.fn(),
    policy: new PolicyEngine(
      () => ({}),
      () => settings.apps,
    ),
  };
  const coordinator = new SelectionCoordinator(options as unknown as SelectionCoordinatorOptions);
  return { coordinator, settings, helper, popup, complete: (value = capture) => complete(value) };
}
describe("selection policy changes during capture", () => {
  it("discards an in-flight capture even when an app is removed then allowed again", async () => {
    const f = fixture();
    const pending = f.coordinator.activateButton();
    f.settings.apps.selectedApps = [];
    f.coordinator.invalidatePolicy();
    f.settings.apps.selectedApps = ["notepad.exe"];
    f.coordinator.invalidatePolicy();
    f.complete();
    await pending;
    expect(f.popup.open).not.toHaveBeenCalled();
    expect(f.coordinator.debugState().latest).toBeNull();
  });
  it("rejects hotkey capture for an unselected application without retaining its text", () => {
    const f = fixture();
    f.settings.apps.selectedApps = [];
    f.helper.emit("selection-detected", capture);
    expect(f.popup.open).not.toHaveBeenCalled();
    expect(f.coordinator.debugState()).toMatchObject({ latest: null, recent: [] });
  });
  it("rejects a late successful hotkey capture after detection is disabled", () => {
    const f = fixture();
    f.settings.selection.enabled = false;
    f.helper.emit("selection-detected", capture);
    expect(f.popup.open).not.toHaveBeenCalled();
    expect(f.coordinator.debugState().latest).toBeNull();
  });
  it("rejects a delayed native hotkey notification after remove and re-add", () => {
    const f = fixture();
    const timestamp = new Date(Date.now() - 1000).toISOString();
    f.settings.apps.selectedApps = [];
    f.coordinator.invalidatePolicy();
    f.settings.apps.selectedApps = ["notepad.exe"];
    f.coordinator.invalidatePolicy();
    f.helper.emit("selection-detected", { ...capture, trigger: "hotkey", timestamp });
    expect(f.popup.open).not.toHaveBeenCalled();
    expect(f.coordinator.debugState()).toMatchObject({ latest: null, recent: [] });
  });
  it("continues opening a permitted capture", async () => {
    const f = fixture();
    const pending = f.coordinator.activateButton();
    f.complete();
    await pending;
    expect(f.popup.open).toHaveBeenCalledOnce();
  });
});
