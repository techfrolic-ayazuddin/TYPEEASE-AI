import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { HELPER_EXE, helperExecutableCandidates, restartDelayMs } from "../../src/main/helper/helper-paths";

describe("restartDelayMs", () => {
  it("backs off exponentially from 500 ms and caps at 30 s", () => {
    expect([1, 2, 3, 4, 5].map(restartDelayMs)).toEqual([500, 1000, 2000, 4000, 8000]);
    expect(restartDelayMs(20)).toBe(30_000);
    expect(restartDelayMs(0)).toBe(500);
  });
});

describe("helperExecutableCandidates", () => {
  it("prefers the override, then the published build, then dotnet build output in development", () => {
    const list = helperExecutableCandidates({
      isPackaged: false,
      appPath: "C:\\app",
      resourcesPath: "C:\\app\\res",
      override: "D:\\custom\\TypeEase.Agent.exe",
    });
    expect(list[0]).toBe("D:\\custom\\TypeEase.Agent.exe");
    expect(list[1]).toBe(join("C:\\app", "resources", "native", HELPER_EXE));
    expect(list.slice(2).every((p) => p.includes(join("bin")) && p.endsWith(HELPER_EXE))).toBe(true);
  });

  it("only uses the unpacked resources folder in packaged builds and ignores overrides", () => {
    const list = helperExecutableCandidates({
      isPackaged: true,
      appPath: "C:\\Program Files\\TypeEase AI\\resources\\app.asar",
      resourcesPath: "C:\\Program Files\\TypeEase AI\\resources",
      override: "D:\\evil.exe",
    });
    expect(list).toEqual([
      join(
        "C:\\Program Files\\TypeEase AI\\resources",
        "app.asar.unpacked",
        "resources",
        "native",
        HELPER_EXE,
      ),
    ]);
  });
});
