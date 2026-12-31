/**
 * Cross-feature journeys. The independent QA run found defects that only appeared when one feature followed another,
 * while every feature test used its own isolated fixture. Here one "app" wires the real services together the way
 * src/main/index.ts does. Only the edges are simulated: Windows (helper, clipboard, microphone) and the network.
 *
 * Simulated input: these tests do not establish physical key, microphone, editor or live provider behaviour.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import initSqlJs from "sql.js";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

type Handler = (...args: unknown[]) => unknown;
const h = vi.hoisted(() => {
  class Session {
    check?: Handler;
    request?: Handler;
    setPermissionCheckHandler(fn: Handler) { this.check = fn; }
    setPermissionRequestHandler(fn: Handler) { this.request = fn; }
  }
  const state = { session: new Session(), handlers: new Map<string, (event: unknown, payload?: unknown) => Promise<unknown>>() };
  let nextId = 10;
  class BrowserWindow {
    readonly listeners = new Map<string, Array<() => void>>();
    focused = true;
    visible = true;
    readonly webContents = {
      id: nextId++, session: state.session, mainFrame: { url: "file:///app/main/index.html" }, send: vi.fn(), on: () => {}, once: () => {},
      setZoomFactor: () => {}, setWindowOpenHandler: () => {}, getURL: () => "file:///app/main/index.html",
    };
    on(event: string, fn: () => void) { this.listeners.set(event, [...(this.listeners.get(event) ?? []), fn]); return this; }
    once(event: string, fn: () => void) { return this.on(event, fn); }
    emit(event: string) { for (const fn of this.listeners.get(event) ?? []) fn(); }
    isDestroyed() { return false; }
    isVisible() { return this.visible; }
    isFocused() { return this.focused; }
    loadFile() { return Promise.resolve(); }
    setAlwaysOnTop() {}
    setBounds() {}
    getBounds() { return { x: 0, y: 0, width: 1, height: 1 }; }
    showInactive() {}
    moveTop() {}
    hide() {}
    close() {}
    setFocusable() {}
  }
  return { state, Session, BrowserWindow };
});
vi.mock("electron", () => ({
  app: { isPackaged: true, once: vi.fn(), getPath: () => "" },
  BrowserWindow: h.BrowserWindow,
  globalShortcut: { register: () => true, unregister: vi.fn(), isRegistered: () => true },
  ipcMain: { on: vi.fn(), removeListener: vi.fn(), removeHandler: vi.fn(), handle: (name: string, fn: never) => h.state.handlers.set(name, fn) },
  nativeTheme: { on: vi.fn(), off: vi.fn(), shouldUseDarkColors: true, themeSource: "system" },
  screen: { screenToDipRect: (_w: unknown, r: unknown) => r },
  shell: {},
}));
vi.mock("../../resources/icon.png?asset", () => ({ default: "icon.png" }));
vi.mock("../../src/main/utils/logging", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, getLogsDirectory: vi.fn() }));
vi.mock("../../src/main/app/lifecycle", () => ({ hideMainWindow: vi.fn(), quitApp: vi.fn(), isAppQuitting: () => false }));
vi.mock("../../src/main/app/window-state", () => ({ getInitialWindowState: () => ({ bounds: {}, isMaximized: false }), trackWindowState: () => {} }));
vi.mock("../../src/main/utils/settings", () => ({
  getSettings: () => ({ appearance: { textSize: 100 } }), subscribeToSettings: () => () => {}, resetSettings: vi.fn(), updateInternal: vi.fn(), updateSetting: vi.fn(),
}));

import { ChatGptWriting } from "../../src/main/chatgpt/writing";
import { AIManager } from "../../src/main/ai/ai-manager";
import { AIService } from "../../src/main/ai/ai-service";
import { MODELS } from "../../src/main/ai/config/models";
import { setupIpcHandlers, type IpcServices } from "../../src/main/ipc";
import { PopupController, type PopupEnvironment, type PopupView } from "../../src/main/popup/popup-controller";
import { HistoryRepository } from "../../src/main/storage/history-repo";
import { SecretStore, type StoredSecret } from "../../src/main/storage/secret-store";
import { PttController } from "../../src/main/voice/ptt-controller";
import { FileTranscriber } from "../../src/main/voice/transcription";
import { installVoiceRuntime } from "../../src/main/voice/voice-runtime";
import { VoiceSession } from "../../src/main/voice/voice-session";
import { createMainWindow } from "../../src/main/windows/main-window";
import { PopupWindow } from "../../src/main/windows/popup-window";
import { SelectionButtonWindow } from "../../src/main/windows/selection-button-window";
import { PcmCapture } from "../../src/renderer/main/voice/pcm-capture";
import { rate } from "../../src/shared/capture-policy";
import { SettingsSchema, type Settings } from "../../src/shared/settings/settings";
import type { PopupAction, PopupState } from "../../src/shared/popup/types";
import type { SelectionDetected } from "../../src/shared/types/helper";
import type { VoiceGesture } from "../../src/shared/voice-ptt";
import type { ProviderId } from "../../src/shared/ai/providers";

type Minutes = 2 | 5 | 10 | 15;
const MODEL = "whisper-large-v3-turbo";
const SPOKEN = "please send the report on Friday";
const rect = { x: 0, y: 0, width: 1200, height: 900 };
const CHAT: Record<string, string> = {
  "https://api.groq.com/openai/v1/chat/completions": "groq",
  "https://api.mistral.ai/v1/chat/completions": "mistral",
  "https://api.deepseek.com/chat/completions": "deepseek",
};
const LIST: Record<string, string> = {
  "https://api.groq.com/openai/v1/models": "groq",
  "https://api.mistral.ai/v1/models": "mistral",
  "https://api.deepseek.com/models": "deepseek",
};
const STT = "https://api.groq.com/openai/v1/audio/transcriptions";
let SQL: Awaited<ReturnType<typeof initSqlJs>>;
beforeAll(async () => {
  SQL = await initSqlJs({ wasmBinary: readFileSync(join("node_modules/sql.js/dist/sql-wasm.wasm")).buffer as ArrayBuffer });
});
const fake = { toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] } satisfies Parameters<typeof vi.useFakeTimers>[0];
beforeEach(() => vi.useFakeTimers(fake));
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const stream = (text: string) => {
  const row = (delta: object, finish: string | null) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return new Response(row({ role: "assistant", content: text }, null) + row({}, "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
};

function app(minutes: Minutes, plan?: ChatGptWriting) {
  const db = new SQL.Database();
  db.run(readFileSync("src/main/storage/migrations/001_init.sql", "utf8"));
  let prefs: Settings = SettingsSchema.parse({
    ai: { activeProvider: "groq", models: { groq: "m-1", mistral: "m-1", deepseek: "m-1" } },
    voice: { enabled: true, minutes, autoInsert: true, provider: "groq", model: MODEL, handsFreeShortcut: "Control+F9" },
  });
  /* ---- network ---- */
  const sent: Array<{ kind: "chat" | "list" | "stt" | "unauthorized"; provider: string; key: string }> = [];
  const reply = {
    chat: (_provider: string, _key: string): Response => stream("Please check this short text."),
    stt: (): Response | Promise<Response> => Response.json({ text: SPOKEN }),
    list: (_provider: string, _key: string): Response => Response.json({ data: [{ id: "m-1" }] }),
  };
  const network = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = (input instanceof Request ? input.url : String(input)).split("?")[0];
    const key = new Headers(init.headers).get("authorization")?.replace("Bearer ", "") ?? "";
    const kind = url === STT ? "stt" : url in CHAT ? "chat" : url in LIST ? "list" : "unauthorized";
    const provider = kind === "stt" ? "groq" : (CHAT[url] ?? LIST[url] ?? url);
    sent.push({ kind, provider, key });
    if (kind === "unauthorized") throw new Error("Unauthorized request in an offline test");
    return kind === "stt" ? reply.stt() : reply[kind](provider, key);
  };
  /* ---- providers ---- */
  const stored = new Map<string, StoredSecret>();
  const secrets = new SecretStore(
    { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
    { read: (k) => stored.get(k) ?? null, write: (k, v) => void (v ? stored.set(k, v) : stored.delete(k)) } as ConstructorParameters<typeof SecretStore>[1],
  );
  const logger = { info: () => {}, warn: () => {} };
  const patchAi = (ai: Partial<Settings["ai"]>) => { prefs = { ...prefs, ai: { ...prefs.ai, ...ai } }; };
  const manager = new AIManager({
    secrets, logger, online: () => true, fetchFn: network as never, allowLocalHttp: false, openAiModel: () => MODELS.fast,
    settings: {
      getActiveProvider: () => prefs.ai.activeProvider, getModel: (p) => prefs.ai.models[p], getConfig: (p) => prefs.ai.config[p] ?? {},
      setActiveProvider: (p) => patchAi({ activeProvider: p }), setModel: (p, m) => patchAi({ models: { ...prefs.ai.models, [p]: m } }),
      setConfig: (p, c) => patchAi({ config: { ...prefs.ai.config, [p]: c } }),
    },
  });
  for (const id of ["groq", "mistral", "deepseek"] as ProviderId[]) manager.saveKey(id, `synthetic-${id}-key-0000`);
  const service = new AIService({
    provider: () => plan?.writing ? plan : manager.provider(), activeProviderId: () => plan?.writing ? plan.id : manager.activeId, modelId: () => plan?.writing ? plan.model : manager.modelId(), logger, backoffMs: 1,
    beginWritingCheck: () => plan?.writing ? () => {} : manager.beginWritingCheck(),
  });
  manager.on("key-changed", (id) => service.clearAuthBlock(id));
  /* ---- Windows ---- */
  const clipboard = { text: "owner clipboard", writes: 0 };
  const copyText = vi.fn(async (text: string) => { clipboard.text = text; clipboard.writes++; return true; });
  const editor = { text: "", undo: [] as string[], applies: 0 };
  const inserted: string[] = [];
  let keysDown = true;
  let latched = false;
  const native = {
    voiceGesture: vi.fn(async (_s: string, id?: string, finish?: boolean, lock?: string): Promise<VoiceGesture> => {
      if (lock !== undefined) latched = true;
      if (finish) return "sealed";
      if (id) return latched ? "latched" : "held";
      return keysDown ? "held" : "released";
    }),
    beginVoice: vi.fn(async (_id: string, _s: string, _insert: boolean, _trace?: boolean, handsFree?: boolean) => {
      latched = !!handsFree;
      return { ok: true, reason: "verified", insertable: true, rect };
    }),
    cancelVoice: vi.fn(async () => undefined),
    insertVoice: vi.fn(async (_id: string, text: string) => { inserted.push(text); return { inserted: true, reason: "inserted" }; }),
    copyText,
  };
  /* ---- windows that share one Electron session ---- */
  const main = createMainWindow() as unknown as InstanceType<typeof h.BrowserWindow>;
  const transcriber = () => new FileTranscriber((id) => secrets.read(id), network as never);
  const voice: VoiceSession = new VoiceSession(() => prefs, transcriber(), service, copyText, () => background.isActive);
  const background: VoiceSession = new VoiceSession(() => prefs, transcriber(), service, copyText, () => voice.isActive);
  installVoiceRuntime(main as unknown as BrowserWindow, voice, () => prefs, () => () => {}, () => {});
  const ptt = new PttController(background, native, () => prefs, () => false, { send: () => {}, show: () => true, hide: () => {} });
  const history = new HistoryRepository({ db, markDirty: () => {} } as unknown as ConstructorParameters<typeof HistoryRepository>[0]);
  setupIpcHandlers(main as unknown as BrowserWindow, {
    voice, ai: { on: vi.fn() }, detection: { on: vi.fn() }, helper: { on: vi.fn(), copyText }, getHistoryRepo: () => history,
  } as unknown as IpcServices);
  /* ---- popup ---- */
  let popup!: PopupState;
  const view: PopupView = {
    send: (next) => { popup = next; }, show: () => {}, setPlacement: () => {}, hide: () => {}, containsPhysical: () => false,
    getPositionDip: () => ({ x: 0, y: 0 }), setPositionDip: () => {}, setHeightDip: () => {},
  };
  const controller = new PopupController(view, service, {
    now: () => Date.now(), displays: () => [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1032 }, scaleFactor: 1 }],
    cursorPhysical: () => ({ x: 1, y: 1 }), reduceMotion: () => false, activeRoute: () => plan?.writing ? plan.route : manager.activeRoute(), copyText,
    applyText: async (_capture, text) => { editor.undo.push(editor.text); editor.text = text; editor.applies++; return { outcome: "applied", method: "paste", clipboardRestore: "restored" }; },
    openMainApp: () => {}, openSettings: () => {}, setTimer: (cb, ms) => setTimeout(cb, ms), clearTimer: (t) => clearTimeout(t as NodeJS.Timeout),
    recordAction: (params) => history.recordEdit(params, true),
  } satisfies PopupEnvironment);
  let captures = 0;
  const url = "file:///app/main/index.html";

  const w = {
    minutes, manager, background, reply, sent, clipboard, editor, inserted, native, voice, ptt, history, main, copyText,
    prefs: () => prefs,
    patchVoice: (patch: Partial<Settings["voice"]>) => { prefs = { ...prefs, voice: { ...prefs.voice, ...patch } }; },
    popup: () => popup,
    count: (kind: "chat" | "list" | "stt") => sent.filter((s) => s.kind === kind).length,
    /** Select text and open the popup. Every selection is unique, so the answer cache never hides a request. */
    async select(text = `please check this short text ${++captures}`) {
      new PopupWindow(() => {}).create();
      new SelectionButtonWindow(() => {}).create();
      editor.text = text;
      controller.open({
        captureId: ++captures, status: "ok", trigger: "hotkey", text, textLength: text.length, method: "uia", isEditable: true,
        app: { windowHandle: "0x10", processId: 1, processName: "notepad.exe", windowClass: "Notepad", appName: "Notepad" },
        rect: { x: 200, y: 200, width: 300, height: 20 }, latencyMs: 5,
      } as unknown as SelectionDetected, null);
      await advance(300);
      return popup;
    },
    async act(action: PopupAction) { controller.handleAction(action); await advance(300); return popup; },
    /** What Electron answers when the voice page asks for the microphone. */
    microphone() {
      let requested = false;
      const contents = { id: main.webContents.id };
      h.state.session.request!(contents, "media", (ok: boolean) => { requested = ok; }, { isMainFrame: true, requestingUrl: url, mediaTypes: ["audio"] });
      return requested && h.state.session.check!(contents, "media", "file://", { mediaType: "audio", requestingUrl: url }) === true;
    },
    ipc: (name: string, payload?: unknown) =>
      h.state.handlers.get(name)!({ sender: main.webContents, senderFrame: main.webContents.mainFrame } as unknown as IpcMainInvokeEvent, payload),
    keys: (down: boolean) => { keysDown = down; },
    async listen(mode: "hold" | "toggle" | "manual" = "hold") {
      keysDown = true;
      const started = mode === "manual" ? ptt.manual(rect) : ptt.begin(undefined, mode === "toggle");
      await advance(320);
      await started;
      const session = ptt.state.session;
      expect(await ptt.report({ type: "stream-ready", session })).toBe(true);
      expect(await ptt.report({ type: "listening", session })).toBe(true);
      expect(ptt.state.phase).toBe("listening");
      return session;
    },
    async release() {
      keysDown = false;
      ptt.nativeEvent({ session: ptt.state.session, phase: "released", reason: "primary-released" });
      await advance(1);
    },
    /** Hand over the finished generated recording the way the overlay renderer does. */
    async deliver(session: string, seconds = 3) {
      keysDown = false;
      if (minutes === 2) {
        const audio = new Uint8Array(256).fill(7);
        audio.set([0x1a, 0x45, 0xdf, 0xa3]);
        const done = ptt.report({ type: "audio", session, audio, duration: seconds * 1000 });
        await advance(60);
        return done;
      }
      const capture = new PcmCapture(session, minutes * 60);
      const block = new Float32Array(rate).fill(0.1);
      for (let i = 0; i < seconds; i++) capture.write(i * rate, block);
      for (const file of capture.stop()) await ptt.report({ type: "segment", session, file });
      const done = ptt.report({ type: "finalized", session, stopFrame: seconds * rate });
      await advance(60);
      return done;
    },
    recover: (action: "retry" | "discard", confirmCharge = true) => {
      const target = { session: ptt.state.session, revision: ptt.state.recovery!.revision };
      return ptt.recover(action === "retry" ? { ...target, action, confirmCharge } : { ...target, action });
    },
    /** One ordinary dictation in every way this duration offers: page button, hold, and hands-free. */
    async dictate() {
      if (minutes === 2) {
        const { session } = voice.arm();
        expect(w.microphone()).toBe(true);
        const audio = new Uint8Array(256).fill(7);
        audio.set([0x1a, 0x45, 0xdf, 0xa3]);
        expect(await voice.transcribe({ session, audio, duration: 3000 })).toMatchObject({ ok: true, text: SPOKEN });
        voice.cancel();
        expect(w.microphone()).toBe(false);
      } else {
        const session = await w.listen("manual");
        await advance(3000);
        await ptt.stop(session);
        await w.deliver(session);
        expect(ptt.reveal()?.original).toBe(SPOKEN);
        ptt.cancel();
      }
      const before = inserted.length;
      const session = await w.listen();
      await advance(3000);
      await w.release();
      await w.deliver(session);
      expect(inserted.slice(before)).toEqual([SPOKEN]);
      await w.rest();
    },
    /** Let the completed card close and the hold re-arm. */
    async rest() { keysDown = false; if (!ptt.state.recovery) ptt.cancel(); await advance(8000); },
    close: () => { controller.handleAction({ type: "close" }); ptt.cancel(); voice.cancel(); db.close(); },
  };
  return w;
}
type App = ReturnType<typeof app>;

/** The twenty journeys from the Stage 15K.1A brief. */
const journeys: Array<[string, (w: App) => Promise<void>]> = [
  ["1 popup, then voice", async (w) => {
    expect(await w.select()).toMatchObject({ phase: "result" });
    await w.act({ type: "close" });
    await w.dictate();
  }],
  ["2 translation, then voice", async (w) => {
    await w.select();
    w.reply.chat = () => stream("कृपया इस छोटे पाठ को जाँच लें।");
    expect(await w.act({ type: "set-output-language", language: "hi" })).toMatchObject({ phase: "result", output: "कृपया इस छोटे पाठ को जाँच लें।" });
    w.reply.chat = () => stream("Please check this short text.");
    await w.act({ type: "close" });
    await w.dictate();
  }],
  ["3 History, Copy, then voice", async (w) => {
    await w.select();
    await w.act({ type: "apply" });
    const [entry] = w.history.list({ limit: 1, offset: 0 }).entries;
    expect(await w.ipc("history:copy", { id: entry.id, field: "result" })).toBe(true);
    expect(w.clipboard.text).toBe("Please check this short text.");
    await w.dictate();
    expect(w.clipboard.text).toBe("Please check this short text.");
  }],
  ["4 voice, then a writing improvement", async (w) => {
    await w.dictate();
    expect(await w.select(`${SPOKEN} ${Date.now()}`)).toMatchObject({ phase: "result", output: "Please check this short text." });
  }],
  ["5 settings change the provider, then writing", async (w) => {
    await w.select();
    w.manager.setActive("mistral");
    expect(await w.select()).toMatchObject({ phase: "result" });
    expect(w.sent.at(-1)).toMatchObject({ kind: "chat", provider: "mistral", key: "synthetic-mistral-key-0000" });
    w.manager.setActive("groq");
  }],
  ["6 invalid credentials, reconnect, then writing", async (w) => {
    const good = w.reply.chat;
    w.reply.chat = () => new Response("{}", { status: 401 });
    expect(await w.select()).toMatchObject({ phase: "error", errorKind: "auth" });
    const asked = w.count("chat");
    await advance(60_000);
    expect(w.count("chat")).toBe(asked); // A rejected key is never sent again by itself.
    w.reply.chat = (provider, key) => (key === "synthetic-new-key-0000" ? good(provider, key) : new Response("{}", { status: 401 }));
    w.manager.saveKey("groq", "synthetic-new-key-0000");
    expect((await w.manager.testConnection("groq")).connection).toBe("connected");
    expect(await w.act({ type: "retry" })).toMatchObject({ phase: "result", error: null });
    w.reply.chat = good;
  }],
  ["7 transcription fails, then retry", async (w) => {
    const good = w.reply.stt;
    w.reply.stt = () => { throw new TypeError("fetch failed"); };
    const session = await w.listen();
    await advance(3000);
    await w.release();
    await w.deliver(session);
    expect(w.ptt.state).toMatchObject({ phase: "review" });
    const asked = w.count("stt");
    const before = w.inserted.length;
    w.reply.stt = good;
    await advance(60_000);
    expect(w.count("stt")).toBe(asked);
    expect(await w.recover("retry", false)).toBe(false);
    expect(await w.recover("retry")).toBe(true);
    expect(w.count("stt")).toBe(asked + 1);
    expect(w.ptt.reveal()?.original).toBe(SPOKEN);
    expect(w.inserted).toHaveLength(before);
    w.ptt.cancel();
  }],
  ["8 window switch, then safe recovery", async (w) => {
    const asked = w.count("stt");
    const before = w.inserted.length;
    const session = await w.listen();
    await advance(3000);
    w.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed" });
    await w.deliver(session);
    expect(w.ptt.state).toMatchObject({ phase: "review", recovery: { held: true } });
    expect(w.count("stt")).toBe(asked);
    expect(await w.recover("retry", false)).toBe(true);
    expect(w.ptt.reveal()?.original).toBe(SPOKEN);
    expect(w.inserted).toHaveLength(before);
    w.ptt.cancel();
  }],
  ["9 hold, Lock, then hands-free Stop", async (w) => {
    const before = w.inserted.length;
    const session = await w.listen();
    expect(await w.ptt.lock(session)).toBe(true);
    w.keys(false); // Lock allows the held keys to be released.
    await advance(3000);
    expect(w.ptt.state.phase).toBe("listening");
    w.keys(true);
    const stopping = w.ptt.begin(undefined, true);
    await advance(50);
    await stopping;
    await w.deliver(session);
    expect(w.inserted).toHaveLength(before + 1);
  }],
  ["10 hands-free, mouse Stop, then review", async (w) => {
    w.patchVoice({ autoInsert: false });
    const session = await w.listen("toggle");
    await advance(3000);
    await w.ptt.stop(session);
    await w.deliver(session);
    expect(w.ptt.state.phase).toBe("review");
    expect(w.ptt.reveal()?.original).toBe(SPOKEN);
    expect(await w.ptt.copy()).toBe(true);
    expect(w.clipboard.text).toBe(SPOKEN);
    w.patchVoice({ autoInsert: true });
  }],
  ["11 cancel, then an immediate restart", async (w) => {
    const asked = w.count("stt");
    const first = await w.listen("toggle");
    w.ptt.cancel();
    await w.deliver(first);
    expect(w.count("stt")).toBe(asked);
    expect(w.ptt.state.recovery).toBeUndefined();
    await advance(100);
    const second = await w.listen("toggle");
    expect(second).not.toBe(first);
    await advance(3000);
    await w.ptt.stop(second);
    await w.deliver(second);
    expect(w.count("stt")).toBe(asked + 1);
  }],
  ["12 repeated popup open and close", async (w) => {
    for (let i = 0; i < 8; i++) {
      expect(await w.select()).toMatchObject({ phase: "result", visible: true });
      await w.act({ type: "close" });
      expect(w.popup().visible).toBe(false);
    }
    await w.dictate();
  }],
  ["13 writing, Apply, then Undo", async (w) => {
    await w.select();
    const original = w.editor.text;
    const applies = w.editor.applies;
    await w.act({ type: "apply" });
    await w.act({ type: "apply" });
    expect(w.editor.applies).toBe(applies + 1); // One edit, so one Undo restores the original.
    expect(w.editor.text).toBe("Please check this short text.");
    w.editor.text = w.editor.undo.pop()!;
    expect(w.editor.text).toBe(original);
  }],
  ["14 copy, then another writing action", async (w) => {
    await w.select();
    await w.act({ type: "copy" });
    w.reply.chat = () => stream("Kindly check this short text.");
    await w.act({ type: "set-mode", mode: "change-tone", tone: "polite" });
    await advance(2000); // The copy timer of the first result must not close the new one.
    expect(w.popup()).toMatchObject({ visible: true, phase: "result", output: "Kindly check this short text." });
    w.reply.chat = () => stream("Please check this short text.");
    await w.act({ type: "close" });
  }],
  ["15 optional formatting fails and original is inserted once", async (w) => {
    const good = w.reply.chat;
    w.patchVoice({ mode: "improve" });
    w.reply.chat = () => new Response("oops", { status: 500 });
    const before = w.inserted.length;
    const asked = w.count("chat");
    const clipboard = w.clipboard.text;
    const session = await w.listen();
    await advance(3000);
    await w.release();
    await w.deliver(session);
    await advance(30_000);
    expect(w.ptt.state.phase).toBe("cancelled");
    expect(w.ptt.reveal()).toBeNull();
    expect(w.inserted.slice(before)).toEqual([SPOKEN]);
    expect(w.count("chat")).toBe(asked + 1);
    expect(w.clipboard.text).toBe(clipboard);
    w.reply.chat = good;
    w.patchVoice({ mode: "original" });
    w.ptt.cancel();
  }],
  ["16 kept recording expires, then a new one", async (w) => {
    const asked = w.count("stt");
    const session = await w.listen();
    await advance(3000);
    w.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed" });
    await w.deliver(session);
    await advance(300_001);
    expect(w.ptt.state).toMatchObject({ phase: "error", message: expect.stringContaining("recording and its text were deleted") });
    expect(w.ptt.reveal()).toBeNull();
    expect(w.count("stt")).toBe(asked);
    await w.rest();
    await w.dictate();
  }],
  ["17 dashboard hidden, then voice", async (w) => {
    w.main.visible = w.main.focused = false;
    w.main.emit("hide");
    w.main.emit("blur");
    expect(w.microphone()).toBe(false);
    const before = w.inserted.length;
    const session = await w.listen();
    await advance(3000);
    await w.release();
    await w.deliver(session);
    expect(w.inserted).toHaveLength(before + 1);
    await w.rest();
    w.main.visible = w.main.focused = true;
    w.main.emit("focus");
    await w.dictate();
  }],
  ["18 sleep or a lost device cleans up", async (w) => {
    const asked = w.count("stt");
    for (const end of ["sleep", "lock", "device"] as const) {
      const session = await w.listen();
      await advance(3000);
      if (end === "device") await w.ptt.report({ type: "error", session, reason: "ended" });
      else w.ptt.pause(end);
      await w.deliver(session);
      if (end !== "device") {
        const attempt = w.ptt.state.session;
        await w.ptt.begin(); // Still asleep or locked: nothing may start.
        expect(w.background.isActive).toBe(false);
        expect(w.ptt.state.session).toBe(attempt);
        w.ptt.resume(end);
      }
      expect(w.ptt.state.recovery).toBeUndefined();
      expect(w.ptt.reveal()).toBeNull();
      await w.rest();
    }
    expect(w.count("stt")).toBe(asked);
    await w.dictate();
  }],
  ["19 several provider changes in a row", async (w) => {
    for (const id of ["mistral", "deepseek", "groq", "mistral", "groq"] as const) {
      w.manager.setActive(id);
      expect((await w.manager.testConnection(id)).connection).toBe("connected");
      expect(await w.select()).toMatchObject({ phase: "result" });
      expect(w.sent.at(-1)).toMatchObject({ kind: "chat", provider: id, key: expect.stringMatching(id === "groq" ? /groq|new/ : id) });
    }
    await w.dictate();
  }],
  ["20 mixed writing and recording cycles", async (w) => {
    for (let i = 0; i < 6; i++) {
      await w.select();
      await w.act(i % 2 ? { type: "copy" } : { type: "apply" });
      const session = await w.listen(i % 3 ? "hold" : "toggle");
      await advance(1500);
      if (i % 3 === 2) w.ptt.cancel();
      else if (i % 3) await w.release();
      else await w.ptt.stop(session);
      await w.deliver(session);
      await w.rest();
    }
    expect(w.background.isActive).toBe(false);
  }],
];

/** Holds after every journey, whatever happened in it. */
function safe(w: App) {
  expect(w.sent.filter((s) => s.kind === "unauthorized")).toEqual([]);
  expect(w.sent.every((s) => s.key.startsWith("synthetic-"))).toBe(true);
  expect(w.inserted.every((text) => text === SPOKEN)).toBe(true);
  expect(w.microphone()).toBe(false);
}

describe.each([2, 5, 10, 15] as const)("cross-feature journeys with a %i-minute limit", (minutes) => {
  it.each(journeys)("cold: %s", async (_name, run) => {
    h.state.session = new h.Session();
    const w = app(minutes);
    await run(w);
    safe(w);
    w.close();
  });
  it.each(journeys)("warm: %s", async (_name, run) => {
    h.state.session = new h.Session();
    const w = app(minutes);
    // Earlier work in the same app: a finished action, a finished dictation and the same journey once before.
    await w.select();
    await w.act({ type: "apply" });
    await w.dictate();
    await run(w);
    await w.act({ type: "close" });
    await w.rest();
    await run(w);
    safe(w);
    w.close();
  });
  it("all journeys one after another in one app", async () => {
    h.state.session = new h.Session();
    const w = app(minutes);
    for (const [, run] of journeys) {
      await run(w);
      await w.act({ type: "close" });
      await w.rest();
      safe(w);
    }
    w.close();
  });
});

it("restores a completed plan answer after an interrupted variation without charging the key provider", async () => {
  h.state.session = new h.Session();
  let requests = 0;
  const plan = new ChatGptWriting({
    accessToken: async () => "fixture", onBoundary: () => {}, reportUsage: () => {},
  }, async (_url, init) => {
    if (init.method === "GET") return Response.json({ models: [{ slug: "local", display_name: "Test", visibility: "list" }] });
    const events: unknown[] = [{ type: "response.output_text.delta", delta: ++requests === 1 ? "Check the draft." : "Partial" }];
    if (requests === 1) events.push({ type: "response.completed", response: { status: "completed" } });
    return new Response(events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join(""), {
      headers: { "content-type": "text/event-stream" },
    });
  });
  await plan.discover();
  plan.configure("local", true, false, plan.state.version);
  const w = app(2, plan);
  try {
    expect(await w.select("check the draft please")).toMatchObject({ phase: "result", output: "Check the draft." });
    expect(await w.act({ type: "set-mode", mode: "change-tone", tone: "polite" })).toMatchObject({
      phase: "error", errorKind: "plan-interrupted", canRestore: true,
    });
    expect(await w.act({ type: "restore-result" })).toMatchObject({ phase: "result", output: "Check the draft." });
    expect(requests).toBe(2);
    expect(w.sent).toEqual([]);
    expect(w.clipboard.writes).toBe(0);
    safe(w);
  } finally {
    w.close();
  }
});
