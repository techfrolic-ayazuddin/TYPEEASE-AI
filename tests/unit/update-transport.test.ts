/** Trusted-policy and downloaded-file boundaries use synthetic bytes, never a release server. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
const mock = vi.hoisted(() => ({
  app: { isPackaged: true, getVersion: () => "1.0.0" },
  read: vi.fn(),
  stat: vi.fn(),
  stream: vi.fn(),
  signature: vi.fn(),
  updater: {
    on: vi.fn(),
    off: vi.fn(),
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
  },
  construct: vi.fn(),
}));
vi.mock("electron", () => ({ app: mock.app }));
vi.mock("node:fs/promises", () => ({ readFile: mock.read, stat: mock.stat }));
vi.mock("node:fs", () => ({ createReadStream: mock.stream }));
vi.mock("../../src/main/updates/windows-signature", () => ({ verifyWindowsSignature: mock.signature }));
vi.mock("electron-updater", () => ({
  NsisUpdater: class {
    constructor(options: unknown) {
      mock.construct(options);
      return mock.updater;
    }
  },
}));
import { createUpdateTransport } from "../../src/main/updates/electron-updates";
const policy = {
  enabled: true,
  provider: "github",
  owner: "qa-fixture",
  repo: "synthetic-releases",
  publisher: "Synthetic QA Publisher",
};
const bytes = Buffer.from("synthetic installer; never executed");
const file = {
  version: "1.1.0",
  name: "TypeEase-AI-Setup-1.1.0.exe",
  size: bytes.length,
  sha512: createHash("sha512").update(bytes).digest("base64"),
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("process", { ...process, platform: "win32", resourcesPath: "C:/QA/resources" });
  mock.app.isPackaged = true;
  mock.read.mockResolvedValue(JSON.stringify(policy));
  mock.signature.mockResolvedValue(true);
  mock.stat.mockResolvedValue({ size: bytes.length });
  mock.stream.mockImplementation(() => Readable.from([bytes]));
});
afterEach(() => vi.unstubAllGlobals());
describe("signed update transport", () => {
  it("does not construct an updater for development or an unsigned current executable", async () => {
    mock.app.isPackaged = false;
    expect(await createUpdateTransport()).toBeNull();
    expect(mock.read).not.toHaveBeenCalled();
    mock.app.isPackaged = true;
    mock.signature.mockResolvedValue(false);
    expect(await createUpdateTransport()).toBeNull();
    expect(mock.construct).not.toHaveBeenCalled();
  });
  it.each([
    { ...policy, enabled: false },
    { ...policy, repo: ".." },
    { ...policy, publisher: "" },
    { ...policy, url: "https://unexpected.example" },
    { ...policy, owner: "../escape" },
  ])("rejects invalid or disabled policy before creating the updater", async (value) => {
    mock.read.mockResolvedValue(JSON.stringify(value));
    expect(await createUpdateTransport()).toBeNull();
    expect(mock.construct).not.toHaveBeenCalled();
  });
  it("fails closed for a missing or malformed policy", async () => {
    mock.read.mockRejectedValueOnce(new Error("missing"));
    expect(await createUpdateTransport()).toBeNull();
    mock.read.mockResolvedValueOnce("{");
    expect(await createUpdateTransport()).toBeNull();
  });
  it("disables automatic installs and verifies exact bytes, publisher and version", async () => {
    const transport = (await createUpdateTransport())!;
    expect(mock.construct).toHaveBeenCalledWith({
      provider: "github",
      owner: policy.owner,
      repo: policy.repo,
    });
    expect(mock.updater).toMatchObject({
      autoDownload: false,
      autoInstallOnAppQuit: false,
      allowDowngrade: false,
      allowPrerelease: false,
      disableWebInstaller: true,
    });
    expect(await transport.verify("C:/QA/update.exe", file)).toBe(true);
    expect(mock.signature).toHaveBeenLastCalledWith("C:/QA/update.exe", policy.publisher, file.version);
    expect(await transport.verify("C:/QA/update.cmd", file)).toBe(false);
    expect(await transport.verify("C:/QA/update.exe", { ...file, size: 1 })).toBe(false);
    expect(
      await transport.verify("C:/QA/update.exe", { ...file, sha512: Buffer.alloc(64).toString("base64") }),
    ).toBe(false);
    mock.signature.mockResolvedValue(false);
    expect(await transport.verify("C:/QA/update.exe", file)).toBe(false);
    expect(mock.updater.quitAndInstall).not.toHaveBeenCalled();
  });
  it("requires a single installer and detaches progress listeners after download errors", async () => {
    const transport = (await createUpdateTransport())!;
    mock.updater.downloadUpdate
      .mockResolvedValueOnce(["a.exe", "b.exe"])
      .mockRejectedValueOnce(new Error("offline"));
    await expect(transport.download(vi.fn())).rejects.toThrow("Unexpected update files");
    await expect(transport.download(vi.fn())).rejects.toThrow("offline");
    expect(mock.updater.off).toHaveBeenCalledTimes(2);
  });
});
