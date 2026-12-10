import { describe, expect, it, vi } from "vitest";
import { UpdateService, validateRelease, type UpdateTransport } from "../../src/main/updates/update-service";
import { StartupRegistration, isStartupLaunch } from "../../src/main/app/startup";
import { Shutdown } from "../../src/main/app/shutdown";
import { PendingWrites } from "../../src/main/app/pending-writes";
import { readFileSync } from "node:fs";

it("initializes NSIS PowerShell support before the custom running-process check", () => {
  const script = readFileSync("build/installer.nsh", "utf8");
  const check = script.slice(script.indexOf("!macro customCheckAppRunning"));
  expect(check.indexOf("!insertmacro IS_POWERSHELL_AVAILABLE")).toBeGreaterThanOrEqual(0);
  expect(check.indexOf("!insertmacro IS_POWERSHELL_AVAILABLE")).toBeLessThan(
    check.indexOf("!insertmacro FIND_PROCESS"),
  );
});
const metadata = () => ({
  version: "1.1.0",
  files: [{ url: "TypeEase-AI-Setup-1.1.0.exe", sha512: Buffer.alloc(64).toString("base64"), size: 100 }],
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function fixture() {
  const transport: UpdateTransport = {
    check: vi.fn(async () => metadata()),
    download: vi.fn(async (progress) => {
      progress(25);
      return "trusted.exe";
    }),
    verify: vi.fn(async () => true),
    cancel: vi.fn(),
    install: vi.fn(),
  };
  const busy = vi.fn(() => false),
    shutdown = vi.fn(async () => undefined),
    changed = vi.fn();
  return {
    transport,
    busy,
    shutdown,
    changed,
    service: new UpdateService(transport, "1.0.0", busy, shutdown, changed),
  };
}
describe("trusted update workflow", () => {
  it("never checks automatically and disables every action without a trusted transport", async () => {
    const f = fixture();
    expect(f.transport.check).not.toHaveBeenCalled();
    const service = new UpdateService(null, "1.0.0", f.busy, f.shutdown, f.changed);
    for (const action of ["check", "download", "install", "cancel"] as const)
      expect((await service.action(action)).phase).toBe("disabled");
    expect(f.shutdown).not.toHaveBeenCalled();
  });
  it("requires explicit check, download, verification and restart; verifies again before installation", async () => {
    const f = fixture();
    await f.service.action("download");
    await f.service.action("install");
    expect(f.transport.download).not.toHaveBeenCalled();
    expect((await f.service.action("check")).phase).toBe("available");
    expect(f.transport.download).not.toHaveBeenCalled();
    expect((await f.service.action("download")).phase).toBe("downloaded");
    expect(f.transport.install).not.toHaveBeenCalled();
    expect(f.changed.mock.calls.some(([state]) => state.percent === 25)).toBe(true);
    await f.service.action("install");
    expect(f.transport.verify).toHaveBeenCalledTimes(2);
    expect(f.shutdown.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(f.transport.install).mock.invocationCallOrder[0],
    );
  });
  it.each(["0.9.0", "1.0.0", "1.1.0-beta", "01.1.0", "99999999999999999.1.0"])(
    "rejects invalid or non-increasing version %s",
    (version) => {
      expect(() => validateRelease({ ...metadata(), version }, "1.0.0")).toThrow();
    },
  );
  it.each([
    "https://evil.example/TypeEase-AI-Setup-1.1.0.exe",
    "../TypeEase-AI-Setup-1.1.0.exe",
    "other.exe",
    "TypeEase-AI-Setup-1.0.0.exe",
  ])("rejects untrusted filename %s", (url) => {
    const data = metadata();
    data.files[0].url = url;
    expect(() => validateRelease(data, "1.0.0")).toThrow();
  });
  it("rejects missing hashes, zero size and multiple executables", () => {
    for (const files of [
      [{ ...metadata().files[0], sha512: "invalid" }],
      [{ ...metadata().files[0], size: 0 }],
      [...metadata().files, ...metadata().files],
    ])
      expect(() => validateRelease({ ...metadata(), files }, "1.0.0")).toThrow();
  });
  it("reports no update and sanitizes offline/server errors", async () => {
    const f = fixture();
    vi.mocked(f.transport.check)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("secret server URL"));
    expect((await f.service.action("check")).phase).toBe("current");
    expect((await f.service.action("check")).phase).toBe("error");
    expect(f.service.state.message).not.toContain("secret");
  });
  it("rejects invalid downloaded installers and changed signatures before restart", async () => {
    for (const failOnRestart of [false, true]) {
      const f = fixture();
      await f.service.action("check");
      vi.mocked(f.transport.verify).mockResolvedValue(failOnRestart);
      await f.service.action("download");
      vi.mocked(f.transport.verify).mockResolvedValue(false);
      await f.service.action("install");
      expect(f.service.state.phase).toBe("error");
      expect(f.transport.install).not.toHaveBeenCalled();
      expect(f.shutdown).not.toHaveBeenCalled();
    }
  });
  it("retains the verified update while recording or writing is active", async () => {
    const f = fixture();
    await f.service.action("check");
    await f.service.action("download");
    f.busy.mockReturnValue(true);
    expect((await f.service.action("install")).phase).toBe("downloaded");
    expect(f.shutdown).not.toHaveBeenCalled();
    f.busy.mockReturnValue(false);
    await f.service.action("install");
    expect(f.transport.install).toHaveBeenCalledOnce();
  });
  it("rechecks busy state after asynchronous signature verification", async () => {
    const f = fixture();
    await f.service.action("check");
    await f.service.action("download");
    f.busy.mockReturnValueOnce(false).mockReturnValue(true);
    await f.service.action("install");
    expect(f.shutdown).not.toHaveBeenCalled();
  });
  it.each(["check", "download"] as const)(
    "ignores late %s completions after cancellation",
    async (action) => {
      const f = fixture(),
        pending = deferred<never>();
      if (action === "download") {
        await f.service.action("check");
        vi.mocked(f.transport.download).mockReturnValue(pending.promise);
      } else vi.mocked(f.transport.check).mockReturnValue(pending.promise);
      const running = f.service.action(action);
      await f.service.action("cancel");
      pending.reject(new Error("cancelled"));
      await running;
      expect(f.service.state.phase).toBe("idle");
      expect(f.transport.install).not.toHaveBeenCalled();
    },
  );
  it("does not install if shutdown cannot flush data", async () => {
    const f = fixture();
    await f.service.action("check");
    await f.service.action("download");
    f.shutdown.mockRejectedValue(new Error("disk full"));
    expect((await f.service.action("install")).phase).toBe("error");
    expect(f.transport.install).not.toHaveBeenCalled();
  });
});
describe("startup registration", () => {
  it("does not touch Windows registration in development", () => {
    const api = { getLoginItemSettings: vi.fn(), setLoginItemSettings: vi.fn() };
    const startup = new StartupRegistration(api, false, "test.exe");
    expect(startup.apply(true).supported).toBe(false);
    expect(api.getLoginItemSettings).not.toHaveBeenCalled();
    expect(api.setLoginItemSettings).not.toHaveBeenCalled();
  });
  it("uses an exact path and separate startup argument, reads actual state, and respects OS disabling", () => {
    const api = {
      getLoginItemSettings: vi.fn(() => ({ openAtLogin: true, executableWillLaunchAtLogin: false })),
      setLoginItemSettings: vi.fn(),
    };
    const startup = new StartupRegistration(api, true, "C:\\Users\\Test Name\\TypeEase AI.exe");
    expect(startup.read().enabled).toBe(false);
    expect(api.setLoginItemSettings).not.toHaveBeenCalled();
    expect(startup.apply(true).message).toContain("did not apply");
    expect(api.setLoginItemSettings).toHaveBeenCalledWith({
      name: "TypeEase AI",
      openAtLogin: true,
      path: "C:\\Users\\Test Name\\TypeEase AI.exe",
      args: ["--startup"],
    });
  });
  it("handles Windows failures and only recognizes the exact startup flag", () => {
    const api = {
      getLoginItemSettings: vi.fn(() => {
        throw Error("OS");
      }),
      setLoginItemSettings: vi.fn(() => {
        throw Error("OS");
      }),
    };
    const startup = new StartupRegistration(api, true, "test.exe");
    expect(startup.read().enabled).toBe(false);
    expect(startup.apply(true).enabled).toBe(false);
    expect(isStartupLaunch(["exe", "--startup"])).toBe(true);
    expect(isStartupLaunch(["exe", "--startup=false"])).toBe(false);
  });
});
describe("graceful shutdown", () => {
  it("cancels recording/AI once, waits for native writes even after failure, then flushes", async () => {
    const writes = new PendingWrites(),
      pending = deferred<void>(),
      events: string[] = [];
    const write = writes.track(pending.promise).catch(() => undefined);
    const shutdown = new Shutdown(
      () => {
        events.push("cancel");
      },
      () => writes.drain(),
      () => {
        events.push("flush");
      },
    );
    const first = shutdown.run();
    expect(shutdown.run()).toBe(first);
    expect(events).toEqual(["cancel"]);
    expect(writes.busy).toBe(true);
    pending.reject(new Error("target changed"));
    await write;
    await first;
    expect(events).toEqual(["cancel", "flush"]);
    expect(shutdown.complete).toBe(true);
    expect(writes.busy).toBe(false);
    await shutdown.run();
    expect(events).toHaveLength(2);
  });
  it("allows a failed flush to be retried without reporting shutdown complete", async () => {
    const flush = vi.fn().mockImplementationOnce(() => {
      throw Error("disk full");
    });
    const shutdown = new Shutdown(vi.fn(), async () => undefined, flush);
    await expect(shutdown.run()).rejects.toThrow();
    expect(shutdown.complete).toBe(false);
    await shutdown.run();
    expect(shutdown.complete).toBe(true);
  });
});
