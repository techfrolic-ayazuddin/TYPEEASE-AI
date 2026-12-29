/** Sign in with ChatGPT as the window sees it: switched off, switched on, and next to the existing providers. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { AIManager, type ManagerSettings } from "../../src/main/ai/ai-manager";
import { MODELS } from "../../src/main/ai/config/models";
import { PROVIDERS } from "../../src/main/ai/providers/registry";
import type { ChatGptAccount } from "../../src/main/chatgpt/account";
import { chatGptSignInEnabled } from "../../src/main/chatgpt/flag";
import { OAuthClient } from "../../src/main/chatgpt/oauth-client";
import { OPENAI_AUTH } from "../../src/main/chatgpt/protocol";
import { setupIpcHandlers, type IpcServices } from "../../src/main/ipc";
import { SecretStore, type StoredSecret } from "../../src/main/storage/secret-store";
import {
  CHATGPT_OFF,
  CHATGPT_PROBLEM_TEXT,
  describeChatGpt,
  type ChatGptProblem,
  type ChatGptState,
  type ChatGptStatus,
} from "../../src/shared/chatgpt";
import { IpcChannels as CH } from "../../src/shared/types/channels";
import { takeBlockedHosts } from "../setup/network-guard";
import { ChatGptStandIn, createBench, fakeWindowsCrypto, type Bench } from "../support/chatgpt-standin";

const { handlers, life } = vi.hoisted(() => ({
  handlers: new Map<string, (event: IpcMainInvokeEvent, payload?: unknown) => Promise<unknown>>(),
  life: { quitting: false },
}));
vi.mock("electron", () => ({
  app: { isPackaged: true },
  shell: {},
  globalShortcut: {},
  ipcMain: {
    removeHandler: vi.fn(),
    handle: (name: string, fn: typeof handlers extends Map<string, infer V> ? V : never) => handlers.set(name, fn),
  },
}));
vi.mock("../../src/main/utils/settings", () => ({ getSettings: vi.fn(), subscribeToSettings: vi.fn() }));
vi.mock("../../src/main/utils/logging", () => ({ logger: { warn: vi.fn(), info: vi.fn() }, getLogsDirectory: vi.fn() }));
vi.mock("../../src/main/app/lifecycle", () => ({ isAppQuitting: () => life.quitting }));

const ACTIONS = [CH.CHATGPT_CONNECT, CH.CHATGPT_CANCEL, CH.CHATGPT_REFRESH, CH.CHATGPT_DISCONNECT, CH.CHATGPT_FORGET];

function openWindow(chatgpt: ChatGptAccount | null) {
  const frame = { url: "file:///app/main/index.html" };
  const sent: Array<[string, unknown]> = [];
  const contents = { id: 7, mainFrame: frame, send: (channel: string, payload: unknown) => sent.push([channel, payload]) };
  const window = { isDestroyed: () => false, isFocused: vi.fn(() => true), isVisible: vi.fn(() => true), webContents: contents };
  const on = vi.fn();
  setupIpcHandlers(window as unknown as BrowserWindow, {
    chatgpt,
    ai: { on },
    detection: { on },
    helper: { on },
  } as unknown as IpcServices);
  const event = { sender: contents, senderFrame: frame };
  const invoke = (channel: string, payload?: unknown, from: unknown = event) =>
    handlers.get(channel)!(from as IpcMainInvokeEvent, payload) as Promise<ChatGptState>;
  return { invoke, window, frame, contents, sent };
}

beforeEach(() => {
  handlers.clear();
  life.quitting = false;
});

describe("the development switch", () => {
  it("is off by default and cannot be turned on in an installed build", () => {
    expect(chatGptSignInEnabled(false, {})).toBe(false);
    expect(chatGptSignInEnabled(true, { TYPEEASE_CHATGPT_SIGN_IN: "1" })).toBe(false);
    for (const value of ["", "0", "true", " 1"])
      expect(chatGptSignInEnabled(false, { TYPEEASE_CHATGPT_SIGN_IN: value })).toBe(false);
    expect(chatGptSignInEnabled(false, { TYPEEASE_CHATGPT_SIGN_IN: "1" })).toBe(true);
  });

  it("when off, answers 'not available' and offers no other channel", async () => {
    const { invoke, sent } = openWindow(null);
    expect(await invoke(CH.CHATGPT_GET_STATE)).toEqual(CHATGPT_OFF);
    for (const channel of ACTIONS) expect(handlers.has(channel)).toBe(false);
    expect(sent).toEqual([]);
  });

  it("loads the account code only when on, and nothing else in the app depends on it", () => {
    const outside = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !file.startsWith(join("main", "chatgpt")))
      .flatMap((file) =>
        [...readFileSync(join("src", file), "utf8").matchAll(/^.*["'](?:[./@\w]*\/)?chatgpt(?:\/[\w-]+)?["'].*$/gm)].map(
          ([line]) => `${file.replaceAll("\\", "/")}: ${line.trim()}`,
        ),
      );
    expect(outside.sort()).toEqual([
      'main/ai/plan-preferences.ts: id: "chatgpt",',
      'main/index.ts: ? (await import("./chatgpt/electron")).createDevelopmentPlan(() => popup?.close(false))',
      'main/index.ts: import { chatGptSignInEnabled } from "./chatgpt/flag";',
      'main/ipc.ts: import type { ChatGptAccount } from "./chatgpt/account";',
      'main/ipc.ts: import { bindChatGptIpc } from "./chatgpt/ipc";',
      'main/ipc.ts: planPanel?: import("./chatgpt/plan-panel").PlanPanel;',
      'renderer/main/screens/settings/sections/ChatGptDevPanel.tsx: import { CHATGPT_PROBLEM_TEXT, type PlanView } from "../../../../../shared/chatgpt";',
      'renderer/main/screens/settings/sections/usePlan.ts: import { CHATGPT_OFF, type PlanCommand, type PlanView } from "../../../../../shared/chatgpt";',
      'shared/types/ipc.ts: chatgpt: import("../chatgpt").ChatGptAPI;',
    ]);
  });
});

describe("IPC", () => {
  let service: ChatGptStandIn;
  let bench: Bench;
  beforeEach(async () => {
    service = await new ChatGptStandIn().start();
    bench = createBench(service);
  });
  afterEach(() => service.stop());

  it("runs the whole life of a sign-in and shows the window no secret", async () => {
    const { invoke, sent } = openWindow(bench.account);
    const answers = [await invoke(CH.CHATGPT_GET_STATE), await invoke(CH.CHATGPT_CONNECT)];
    expect(answers[1]).toMatchObject({ status: "connected", account: { email: "person@example.com" } });
    answers.push(await invoke(CH.CHATGPT_REFRESH), await invoke(CH.CHATGPT_DISCONNECT), await invoke(CH.CHATGPT_FORGET));
    expect(answers.map((state) => state.status)).toEqual([
      "disconnected",
      "connected",
      "connected",
      "disconnected",
      "disconnected",
    ]);
    expect(new Set(sent.map(([channel]) => channel))).toEqual(new Set([CH.CHATGPT_STATE_CHANGED]));
    const seen = JSON.stringify([answers, sent]);
    expect(service.secrets.length).toBeGreaterThan(4);
    for (const secret of [...service.secrets, bench.vault.hostId(), "oaiapp_", "user-1"]) expect(seen).not.toContain(secret);
    const allowed = new Set(["available", "status", "attempt", "account", "planPermission", "problem", "remembered"]);
    for (const state of [...answers, ...sent.map(([, state]) => state as ChatGptState)])
      for (const key of Object.keys(state)) expect(allowed).toContain(key);
  });

  it("refuses other windows, embedded pages, foreign addresses and calls while closing", async () => {
    const { invoke, frame, contents } = openWindow(bench.account);
    for (const channel of [CH.CHATGPT_GET_STATE, ...ACTIONS])
      for (const from of [
        { sender: { id: 8, mainFrame: frame }, senderFrame: frame },
        { sender: contents, senderFrame: { ...frame } },
        { sender: contents, senderFrame: null },
      ])
        await expect(invoke(channel, undefined, from)).rejects.toThrow("rejected");
    frame.url = "https://auth.openai.com/";
    await expect(invoke(CH.CHATGPT_CONNECT)).rejects.toThrow("rejected");
    frame.url = "file:///app/main/index.html";
    life.quitting = true;
    await expect(invoke(CH.CHATGPT_CONNECT)).rejects.toThrow("closing");
    expect(bench.opened).toEqual([]);
    expect(bench.states).toEqual([]);
  });

  it("accepts no instructions from the window", async () => {
    const { invoke } = openWindow(bench.account);
    for (const channel of [CH.CHATGPT_GET_STATE, CH.CHATGPT_CONNECT, CH.CHATGPT_REFRESH, CH.CHATGPT_DISCONNECT, CH.CHATGPT_FORGET])
      for (const payload of [{ url: "https://example.com" }, "x", null, { scope: "all" }])
        await expect(invoke(channel, payload)).rejects.toThrow();
    for (const payload of [undefined, "", "attempt", 5, { attempt: "x" }])
      await expect(invoke(CH.CHATGPT_CANCEL, payload)).rejects.toThrow();
    expect(bench.states).toEqual([]);
  });

  it("opens the browser and signs out only while the user is in the window", async () => {
    const { invoke, window } = openWindow(bench.account);
    window.isFocused.mockReturnValue(false);
    for (const channel of [CH.CHATGPT_CONNECT, CH.CHATGPT_DISCONNECT, CH.CHATGPT_FORGET])
      await expect(invoke(channel)).rejects.toThrow("Open TypeEase AI first");
    window.isFocused.mockReturnValue(true);
    window.isVisible.mockReturnValue(false);
    await expect(invoke(CH.CHATGPT_CONNECT)).rejects.toThrow("Open TypeEase AI first");
    expect(bench.opened).toEqual([]);
  });

  it("cancels only the sign-in that the window shows", async () => {
    bench.choices = ["never"];
    const { invoke } = openWindow(bench.account);
    const done = invoke(CH.CHATGPT_CONNECT);
    await vi.waitFor(() => expect(bench.account.state.status).toBe("awaiting-browser"), { interval: 5 });
    expect((await invoke(CH.CHATGPT_CANCEL, crypto.randomUUID())).status).toBe("awaiting-browser");
    const { attempt } = await invoke(CH.CHATGPT_GET_STATE);
    expect((await invoke(CH.CHATGPT_CANCEL, attempt)).problem).toBe("cancelled");
    expect((await done).problem).toBe("cancelled");
  });
});

describe("existing providers", () => {
  it("keep their keys, selection and requests through every ChatGPT change", async () => {
    const service = await new ChatGptStandIn().start();
    try {
      const windows = fakeWindowsCrypto();
      const keys = new Map<string, StoredSecret>();
      const secrets = new SecretStore(windows, {
        read: (id) => keys.get(id) ?? null,
        write: (id, secret) => void (secret ? keys.set(id, secret) : keys.delete(id)),
        list: () => [...keys.keys()],
      });
      let active = "groq";
      const changes = vi.fn();
      const settings: ManagerSettings = {
        getActiveProvider: () => active,
        getModel: () => undefined,
        getConfig: () => ({}),
        setActiveProvider: (id) => ((active = id), changes()),
        setModel: changes,
        setConfig: changes,
      };
      const fetchFn = vi.fn();
      const manager = new AIManager({
        secrets,
        settings,
        online: () => true,
        logger: { info: () => undefined, warn: () => undefined },
        fetchFn: fetchFn as never,
        allowLocalHttp: false,
        openAiModel: () => MODELS.fast,
      });
      secrets.save("openai", `sk-${"o".repeat(40)}`);
      secrets.save("groq", `gsk_${"g".repeat(40)}`);
      const before = JSON.stringify([[...keys], manager.state()]);
      const same = () => {
        expect(JSON.stringify([[...keys], manager.state()])).toBe(before);
        expect(changes).not.toHaveBeenCalled();
        expect(fetchFn).not.toHaveBeenCalled();
      };

      const { account } = createBench(service, {}, undefined, windows);
      expect((await account.connect()).status).toBe("connected");
      same();
      service.disconnectEverywhere();
      expect((await account.refresh()).status).toBe("reconnection-required");
      await expect(account.accessToken()).rejects.toMatchObject({ problem: "session-ended" });
      same();
      expect((await account.connect()).status).toBe("connected");
      await account.disconnect();
      await account.forget();
      same();
      expect(secrets.read("openai")).toBe(`sk-${"o".repeat(40)}`);

      // And the other way round.
      expect((await account.connect()).status).toBe("connected");
      manager.removeKey("groq");
      expect(account.state.status).toBe("connected");
    } finally {
      await service.stop();
    }
  });

  it("keep plan inference separate from API keys and OAuth endpoints", () => {
    expect(JSON.stringify(PROVIDERS).toLowerCase()).not.toContain("chatgpt");
    const files = readdirSync("src/main/chatgpt").filter(file => file !== "writing.ts").map((file) => readFileSync(join("src/main/chatgpt", file), "utf8"));
    expect(readFileSync("src/main/chatgpt/writing.ts","utf8").match(/https:[^"]+/g)).toEqual([
      "https://api.openai.com/v1/responses", "https://api.openai.com/v1/models",
    ]);
    expect(files.join()).not.toMatch(/\/v1\/(responses|chat|models|audio)/);
  });
});

describe("network", () => {
  it("is not touched by starting, reading the state or waiting for a click", async () => {
    const fetchFn = vi.fn();
    const service = await new ChatGptStandIn().start();
    const { account, file, opened } = createBench(service, { oauth: new OAuthClient(fetchFn) });
    const { invoke } = openWindow(account);
    for (let i = 0; i < 3; i++) expect((await invoke(CH.CHATGPT_GET_STATE)).status).toBe("disconnected");
    await account.stop();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(opened).toEqual([]);
    expect(file.writes).toBe(0);
    expect(service.requests).toEqual([]);
    await service.stop();
  });

  it("is closed for tests: a request to the real sign-in service never leaves this computer", async () => {
    // A public, harmless address. The guard refuses it before a connection exists.
    const client = new OAuthClient((url, init) => fetch(url, init));
    expect(client.endpoints).toBe(OPENAI_AUTH);
    await expect(client.signingKeys()).rejects.toMatchObject({ problem: "network" });
    expect(takeBlockedHosts()).toEqual(["auth.openai.com"]);
  });

  it("follows no redirect to another place", async () => {
    const service = await new ChatGptStandIn().start();
    const other = await new ChatGptStandIn().start();
    const { createServer } = await import("node:http");
    const redirect = createServer((_request, response) => response.writeHead(307, { location: other.endpoints.token }).end());
    await new Promise<void>((resolve) => redirect.listen(0, "127.0.0.1", resolve));
    const { port } = redirect.address() as { port: number };
    const client = new OAuthClient((url, init) => fetch(url, init), {
      ...service.endpoints,
      token: `http://127.0.0.1:${port}/token`,
    });
    await expect(client.refresh("oaiapp_1", "refresh-secret")).rejects.toMatchObject({ problem: "network" });
    expect(other.requests).toEqual([]);
    redirect.closeAllConnections();
    await Promise.all([service.stop(), other.stop(), new Promise((resolve) => redirect.close(resolve))]);
  });

  it("gives up on a service that never answers", async () => {
    const service = await new ChatGptStandIn().start();
    service.hold["/token"] = new Promise(() => undefined);
    const client = new OAuthClient((url, init) => fetch(url, init), service.endpoints, 30);
    await expect(client.refresh("oaiapp_1", "x")).rejects.toMatchObject({ problem: "network" });
    await service.stop();
  });
});

describe("texts", () => {
  const state = (status: ChatGptStatus, problem?: ChatGptProblem): ChatGptState => ({
    available: true,
    status,
    planPermission: false,
    problem,
  });

  it("explain every problem in plain words", () => {
    for (const [problem, text] of Object.entries(CHATGPT_PROBLEM_TEXT)) {
      expect(text).toMatch(/^[A-Z].*\.$/);
      expect(text).not.toMatch(/OAuth|token|scope|PKCE|callback|IPC|—/i);
      expect(describeChatGpt(state("error", problem as ChatGptProblem))).toContain(text);
    }
    expect(describeChatGpt(CHATGPT_OFF)).toBe("Sign in with ChatGPT is not available in this version.");
  });

  it("tell a user without plan permission what to do, and promise that keys are safe when a sign-in ends", () => {
    expect(describeChatGpt(state("connected-without-plan"))).toMatch(/no permission to use your ChatGPT plan.*API key/);
    expect(describeChatGpt(state("reconnection-required", "session-ended"))).toContain("API keys are not affected");
  });
});
