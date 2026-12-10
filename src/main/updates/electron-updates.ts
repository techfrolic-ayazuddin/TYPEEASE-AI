import { app } from "electron";
import { NsisUpdater } from "electron-updater";
import { CancellationToken } from "builder-util-runtime";
import { readFile, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import type { UpdateTransport } from "./update-service";
import { verifyWindowsSignature } from "./windows-signature";

const Policy = z
  .object({
    enabled: z.literal(true),
    provider: z.literal("github"),
    owner: z.string().regex(/^[\w-]+$/),
    repo: z
      .string()
      .regex(/^[\w.-]+$/)
      .refine((value) => value !== "." && value !== ".."),
    publisher: z.string().trim().min(1).max(200),
  })
  .strict();

/** No environment/renderer feed override. Local unsigned packages never create a network-capable updater. */
export async function createUpdateTransport(): Promise<UpdateTransport | null> {
  if (!app.isPackaged || process.platform !== "win32") return null;
  try {
    const policy = Policy.parse(
      JSON.parse(await readFile(join(process.resourcesPath, "update-policy.json"), "utf8")),
    );
    if (!(await verifyWindowsSignature(process.execPath, policy.publisher, app.getVersion()))) return null;
    const updater = new NsisUpdater({ provider: "github", owner: policy.owner, repo: policy.repo });
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowDowngrade = false;
    updater.allowPrerelease = false;
    updater.disableWebInstaller = true;
    updater.disableDifferentialDownload = true;
    updater.logger = null; // Do not log feed bodies, URLs or downloaded paths.
    updater.on("error", () => undefined); // Methods report sanitized errors through UpdateService.
    let token = new CancellationToken();
    return {
      check: async () => {
        const result = await updater.checkForUpdates();
        return result?.isUpdateAvailable ? result.updateInfo : null;
      },
      download: async (progress) => {
        token = new CancellationToken();
        const listener = (value: { percent: number }) => progress(value.percent);
        updater.on("download-progress", listener);
        try {
          const paths = await updater.downloadUpdate(token);
          if (paths.length !== 1) throw new Error("Unexpected update files");
          return paths[0];
        } finally {
          updater.off("download-progress", listener);
        }
      },
      cancel: () => token.cancel(),
      verify: async (path, file) => {
        // Only updater-returned files are supplied by UpdateService; no IPC accepts a path.
        if (!path.toLowerCase().endsWith(".exe") || (await stat(path)).size !== file.size) return false;
        const hash = createHash("sha512");
        for await (const chunk of createReadStream(path)) hash.update(chunk);
        return (
          hash.digest("base64") === file.sha512 &&
          (await verifyWindowsSignature(path, policy.publisher, file.version))
        );
      },
      install: () => updater.quitAndInstall(false, true),
    };
  } catch {
    return null;
  }
}
