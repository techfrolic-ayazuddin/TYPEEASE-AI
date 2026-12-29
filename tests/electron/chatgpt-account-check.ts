/**
 * Sign in with ChatGPT in real Electron: Windows encryption, the credential file, net.fetch, the built preload and
 * the real IPC checks. Offline: OpenAI is the local stand-in, the browser is simulated, names do not resolve.
 *
 *   npm run build
 *   npx rolldown tests/electron/chatgpt-account-check.ts --platform node --external electron --format cjs --file <out>/check.cjs
 *   set TYPEEASE_QA_OUT=<out>, then run twice:  npx electron <out>/check.cjs first   and   npx electron <out>/check.cjs second
 *
 * The second run is a real restart: it must read what the first one saved.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { app, BrowserWindow, safeStorage } from "electron";
import { createChatGptAccount } from "../../src/main/chatgpt/electron";
import { setupIpcHandlers, type IpcServices } from "../../src/main/ipc";
import type { ChatGptState } from "../../src/shared/chatgpt";
import { ChatGptStandIn, visit, type Choice } from "../support/chatgpt-standin";

const out = resolve(process.env.TYPEEASE_QA_OUT!);
const second = process.argv.includes("second");
const profile = join(out, "profile");
app.setPath("userData", profile);
app.setPath("logs", join(profile, "logs"));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND, EXCLUDE 127.0.0.1");

const passed: string[] = [];
const finish = (error?: unknown) => {
  writeFileSync(
    join(out, second ? "second.json" : "first.json"),
    JSON.stringify({ passed, failure: error ? String((error as Error).stack ?? error) : null }, null, 2),
  );
  app.exit(error ? 1 : 0);
};
setTimeout(() => finish(new Error("timeout")), 40_000);
const step = async (name: string, work: () => Promise<void> | void) => {
  await work();
  passed.push(name);
};

async function check(): Promise<void> {
  await app.whenReady();
  const service = await new ChatGptStandIn().start();
  const opened: string[] = [];
  let choice: Choice | "never" = {};
  const account = createChatGptAccount(service.endpoints, async (url) => {
    opened.push(url);
    if (choice !== "never") void visit(service.approve(url, choice));
  });

  const page = join(out, "blank.html");
  writeFileSync(page, "<!doctype html><title>check</title>");
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: resolve("out/preload/main.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // The window stays hidden, so the person in front of it is simulated.
  window.isFocused = () => true;
  window.isVisible = () => true;
  const on = () => undefined;
  setupIpcHandlers(window, { chatgpt: account, ai: { on }, detection: { on }, helper: { on } } as unknown as IpcServices);
  await window.loadFile(page);
  const js = <T>(code: string, gesture = false): Promise<T> => window.webContents.executeJavaScript(code, gesture);
  const call = (method: string) => js<ChatGptState>(`window.electronAPI.chatgpt.${method}`);
  /** Chromium treats a click as recent for some seconds, so only the sign-in button gets one. */
  const click = () => js<ChatGptState>("window.electronAPI.chatgpt.connect()", true);
  await js("window.states = []; void window.electronAPI.chatgpt.onState((s) => window.states.push(s))");
  const file = join(profile, "chatgpt-account.json");
  const secrets = () => [...service.secrets, account["options"].vault.hostId()];

  await step("Windows encryption is available", () => assert.equal(safeStorage.isEncryptionAvailable(), true));
  await step("the window can reach nine functions and no Node or ipcRenderer", async () => {
    assert.deepEqual(await js("Object.keys(window.electronAPI.chatgpt).sort()"), [
      "cancel", "connect", "disconnect", "forget", "getState", "onPlan", "onState", "plan", "refresh",
    ]);
    assert.deepEqual(await js("[typeof require, typeof process, typeof ipcRenderer]"), ["undefined", "undefined", "undefined"]);
  });

  if (second) {
    await step("a restart keeps the sign-in without any request", async () => {
      const state = await call("getState()");
      assert.equal(state.status, "connected");
      assert.equal(state.account?.email, "person@example.com");
      assert.deepEqual(service.requests, []);
    });
    await step("removing the account leaves only the sealed host ID", async () => {
      assert.equal((await call("forget()")).status, "disconnected");
      assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8"))).sort(), ["host", "version"]);
    });
  } else {
    await step("reading the state writes nothing", async () => {
      assert.equal((await call("getState()")).status, "disconnected");
      assert.equal(existsSync(file), false);
    });
  }

  await step("a page without a click cannot open the browser", async () => {
    assert.equal((await call("connect()")).status, "disconnected");
    assert.deepEqual(opened, []);
  });
  await step("sign-in works through the real bridge, IPC and net.fetch", async () => {
    const state = await click();
    assert.equal(state.status, "connected", JSON.stringify(state));
    assert.equal(state.planPermission, true);
    assert.deepEqual(await js("window.states.map((s) => s.status)"), [
      ...(second ? ["disconnected"] : []), "connecting", "awaiting-browser", "connecting", "connected",
    ]);
  });
  await step("renewal works through net.fetch", async () => {
    const before = service.secrets.length;
    assert.equal((await call("refresh()")).status, "connected");
    assert.ok(service.secrets.length > before);
  });
  await step("the file holds ciphertext from Windows encryption only", () => {
    const text = readFileSync(file, "utf8");
    for (const secret of [...secrets(), "person@example.com", "oaiapp_", "user-1"]) assert.ok(!text.includes(secret));
    const { account: sealed } = JSON.parse(text) as { account: string };
    assert.equal(Buffer.from(sealed, "base64").subarray(0, 3).toString(), "v10");
    assert.equal(existsSync(join(profile, "secrets.json")), false);
  });
  await step("net.fetch refuses a redirect and the sign-in is kept", async () => {
    const seen: string[] = [];
    const trap = createServer((request, response) => {
      seen.push(request.url!);
      if (request.url === "/token") response.writeHead(307, { location: "/elsewhere" });
      response.end("{}");
    });
    await new Promise<void>((done) => trap.listen(0, "127.0.0.1", done));
    const { port } = trap.address() as { port: number };
    const endpoints = service.endpoints as { token: string };
    const real = endpoints.token;
    endpoints.token = `http://127.0.0.1:${port}/token`;
    const state = await call("refresh()");
    endpoints.token = real;
    trap.closeAllConnections();
    trap.close();
    assert.deepEqual(seen, ["/token"]);
    assert.equal(state.problem, "network");
    assert.equal(state.status, "connected");
  });
  await step("closing the app closes an open sign-in", async () => {
    choice = "never";
    const open = click();
    while (account.state.status !== "awaiting-browser") await new Promise((done) => setTimeout(done, 10));
    const address = new URL(opened.at(-1)!).searchParams.get("redirect_uri")!;
    assert.equal((await visit(address)).status, 400);
    await account.stop();
    assert.equal((await open).problem, "cancelled");
    assert.equal((await visit(address)).status, 0);
  });
  if (second) {
    await step("sign-out is confirmed and deletes the tokens", async () => {
      const state = await call("disconnect()");
      assert.equal(state.status, "disconnected");
      assert.equal(state.problem, undefined);
      assert.equal(service.revoked.length, 1);
    });
    await step("a destroyed file means signed out, and signing in works again", async () => {
      writeFileSync(file, "{broken");
      choice = {};
      assert.equal((await call("getState()")).status, "disconnected");
      assert.equal((await click()).status, "connected");
      assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8"))).sort(), ["account", "host", "version"]);
    });
  }
  await step("neither the window nor the log file contains a secret", async () => {
    const log = readFileSync(join(profile, "logs", "typeease-ai.log"), "utf8");
    const seen = await js<string>("JSON.stringify(window.states)");
    assert.match(log, /ChatGPT account \{"event":"signed-in"\}/);
    for (const secret of [...secrets(), "oaiapp_"]) assert.ok(!log.includes(secret) && !seen.includes(secret));
    assert.ok(!log.includes("person@example.com") && !log.includes("redirect_uri"));
  });
  await service.stop();
}

check().then(() => finish(), finish);
