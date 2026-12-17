/** Run with node tests/audio/check.cjs. Emit only fixture code to a temporary directory. */
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
async function build() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "typeease-pcm-"));
  try {
    const { build } = await import("vite");
    for (const name of ["worklet", "offline"]) {
      await build({
        configFile: false,
        publicDir: false,
        logLevel: "error",
        build: {
          outDir: dir,
          emptyOutDir: false,
          lib: { entry: path.join(__dirname, name + ".ts"), formats: ["es"], fileName: () => name + ".js" },
        },
      });
    }
    fs.writeFileSync(
      path.join(dir, "index.html"),
      `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; worker-src 'self'"><script type="module" src="./offline.js"></script>`,
    );
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = require("node:child_process").spawnSync(require("electron"), [__filename, dir], {
      env,
      stdio: "inherit",
      timeout: 90000,
    });
    process.exitCode = result.status ?? 1;
  } finally {
    if (
      path.dirname(dir) === os.tmpdir() &&
      path.basename(dir).startsWith("typeease-pcm-") &&
      !fs.lstatSync(dir).isSymbolicLink()
    )
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
if (!process.versions.electron) void build();
else {
  const { app, BrowserWindow } = require("electron");
  const dir = process.argv[2];
  app.setPath("userData", dir);
  app.whenReady().then(() => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: "pcm-only",
      },
    });
    const wc = win.webContents;
    wc.session.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    wc.session.setPermissionCheckHandler(() => false);
    wc.session.webRequest.onBeforeRequest((details, cb) => cb({ cancel: !details.url.startsWith("file:") }));
    let verified = 0;
    const mainBaseline = process.memoryUsage().rss;
    wc.on("console-message", (details) => {
      const { message } = details;
      if (message.startsWith("verified ")) {
        verified++;
        const renderer = app.getAppMetrics().find((p) => p.pid === wc.getOSProcessId());
        console.log(
          message,
          "rendererKiB",
          renderer?.memory.workingSetSize,
          "peakKiB",
          renderer?.memory.peakWorkingSetSize,
          "mainRSS",
          process.memoryUsage().rss,
        );
      } else console.log(message);
    });
    win.on("page-title-updated", (_e, title) => {
      if (title === "passed" || title === "failed") app.exit(title === "passed" && verified === 7 ? 0 : 1);
    });
    console.log("Electron", process.versions.electron, "main baseline", mainBaseline);
    setTimeout(() => app.exit(2), 60000);
    void win.loadFile(path.join(dir, "index.html"));
  });
}
