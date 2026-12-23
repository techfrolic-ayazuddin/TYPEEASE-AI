import { app, BrowserWindow, ipcMain, session } from "electron";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { PopupWindow } from "../../src/main/windows/popup-window";
import { SelectionButtonWindow } from "../../src/main/windows/selection-button-window";
import { INITIAL_POPUP_STATE } from "../../src/shared/popup/types";
Reflect.deleteProperty(process.env, "ELECTRON_RENDERER_URL");
const profile = mkdtempSync(join(tmpdir(), "typeease-window-test-"));
app.setPath("userData", profile);
app.on("window-all-closed", () => {});
const listeners = () =>
  ipcMain
    .eventNames()
    .map((name) => [String(name), ipcMain.listenerCount(name)])
    .sort();
async function test() {
  setTimeout(() => {
    console.error("watchdog");
    app.exit(1);
  }, 95000).unref();
  process.on("uncaughtException", (e) => {
    console.error(e);
    app.exit(1);
  });
  await app.whenReady();
  app.on("browser-window-created", (_, win) => {
    win.webContents.on("did-finish-load", () => console.log("loaded", win.id));
    win.webContents.on("render-process-gone", (_, info) => console.log(info.reason));
  });
  console.log(profile);
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (_, done) =>
    done({ cancel: true }),
  );
  session.defaultSession.setPermissionRequestHandler((_, __, done) => done(false));
  const original = listeners();
  const popup = new PopupWindow((action) => assert.equal(action.type, "resize"));
  const button = new SelectionButtonWindow(() => assert.fail());
  assert.equal(BrowserWindow.getAllWindows().length, 0);
  let active;
  for (let i = 0; i < 51; i++) {
    const start = Date.now();
    const output = "Blue seven " + i;
    popup.send({ ...INITIAL_POPUP_STATE, visible: true, phase: "result", output, original: "Blue seven" });
    popup.show({ window: { x: 100, y: 100, width: 412, height: 360 } } as Parameters<typeof popup.show>[0]);
    button.showFor({ anchor: { x: 550, y: 300 } } as Parameters<typeof button.showFor>[0]);
    for (;;) {
      const wins = BrowserWindow.getAllWindows();
      assert.equal(wins.length, 2);
      const view = wins.find((w) => w.webContents.getURL().includes("popup/index.html"));
      if (
        view?.isVisible() &&
        !view.webContents.isLoading() &&
        (await Promise.race([
          view.webContents.executeJavaScript(
            "document.body.innerText.includes(" + JSON.stringify(output) + ")",
          ),
          wait(2000).then(() => false),
        ]))
      )
        break;
      assert(Date.now() - start < 10000, "Missing popup result");
      await wait(20);
    }
    active ??= listeners();
    assert.deepEqual(listeners(), active);
    console.log(i, Date.now() - start);
    button.hide();
    popup.hide();
    if (i === 49) {
      await wait(61000);
      assert.equal(BrowserWindow.getAllWindows().length, 0);
      assert.deepEqual(listeners(), original);
    }
  }
  button.destroy();
  popup.destroy();
  assert.deepEqual(listeners(), original);
  console.log("completed");
}
test().then(
  () => app.quit(),
  (err) => {
    console.error(err);
    app.exit(1);
  },
);
