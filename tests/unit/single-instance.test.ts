/** An OS login launch must not bring an existing window to the foreground. */
import { beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ lock: vi.fn(), on: vi.fn(), show: vi.fn() }));
vi.mock("electron", () => ({ app: { requestSingleInstanceLock: mock.lock, on: mock.on } }));
vi.mock("../../src/main/app/lifecycle", () => ({ showMainWindow: mock.show }));
vi.mock("../../src/main/utils/logging", () => ({ logger: { info: vi.fn() } }));
import { initializeSingleInstance } from "../../src/main/app/single-instance";
beforeEach(() => vi.clearAllMocks());
it("does not initialize a second instance", () => {
  mock.lock.mockReturnValue(false);
  expect(initializeSingleInstance()).toBe(false);
  expect(mock.on).not.toHaveBeenCalled();
});
it("opens normal second launches and keeps startup launches hidden", () => {
  mock.lock.mockReturnValue(true);
  expect(initializeSingleInstance()).toBe(true);
  const listener = mock.on.mock.calls[0][1];
  listener({}, ["C:/Program Files/TypeEase AI.exe", "--startup"]);
  expect(mock.show).not.toHaveBeenCalled();
  listener({}, ["C:/Program Files/TypeEase AI.exe"]);
  expect(mock.show).toHaveBeenCalledOnce();
});
