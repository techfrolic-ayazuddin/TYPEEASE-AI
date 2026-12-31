/**
 * TypeEase AI - Supervises the native helper (TypeEase.Agent.exe).
 *
 * Starts it as a windowless child process, waits for `ready`, pushes configuration, pings it
 * periodically and restarts it with exponential backoff when it crashes or stops answering.
 * The helper exits on its own when our stdin closes or this process dies (it watches its parent),
 * and stop() terminates it explicitly, so it is never left orphaned.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { app } from "electron";
import { z } from "zod";
import { VoiceGestureSchema, NativeVoiceBeginSchema, NativeVoiceEventSchema, NativeVoiceInsertSchema, type NativeVoiceEvent } from "../../shared/voice-ptt";
import {
  type AutoDetectStatus,
  type HelperStatus,
  type HotkeyStatus,
  HotkeyStatusSchema,
  type SelectionAvailable,
  type SelectionDetected,
  SelectionDetectedSchema,
  type SelectionProbe,
} from "../../shared/types/helper";
import { logger } from "../utils/logging";
import {
  ClipboardCopyResultSchema,
  ConfigUpdateResultSchema,
  HelperMethods,
  type HelperConfig,
  NotificationSchemas,
  PingResultSchema,
  PROTOCOL_VERSION,
  ShutdownResultSchema,
  TextReplaceResultSchema,
  type TextReplaceRequest,
  type TextReplaceResult,
  WindowFocusResultSchema,
  type WindowFocusResult,
} from "./protocol";
import { RpcClient } from "./rpc-client";
import { helperExecutableCandidates, restartDelayMs } from "./helper-paths";
import { PendingWrites } from "../app/pending-writes";

export { HELPER_EXE, helperExecutableCandidates, restartDelayMs } from "./helper-paths";

const READY_TIMEOUT_MS = 8_000;
const PING_INTERVAL_MS = 5_000;
const PING_TIMEOUT_MS = 2_000;
const MAX_MISSED_PINGS = 2;
const STABLE_AFTER_MS = 60_000;
const MAX_RESTARTS_BEFORE_GIVING_UP = 8;

export interface HelperSupervisorEvents {
  "voice-phase": [NativeVoiceEvent];
  status: [HelperStatus];
  "selection-detected": [SelectionDetected];
  "selection-available": [SelectionAvailable];
  "pointer-down": [{ x: number; y: number; button: string }];
  "selection-probe": [SelectionProbe];
  "foreground-changed": [{ windowHandle: string; processId: number }];
}

export class HelperSupervisor extends EventEmitter<HelperSupervisorEvents> {
  private child: ChildProcessWithoutNullStreams | null = null;
  private rpc: RpcClient | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  private readyTimer: NodeJS.Timeout | null = null;
  private stableTimer: NodeJS.Timeout | null = null;
  private missedPings = 0;
  private consecutiveFailures = 0;
  private stopping = false;
  private readonly writes = new PendingWrites();
  get writing(): boolean { return this.writes.busy; }
  private config: HelperConfig;
  private configQueue: Promise<void> = Promise.resolve();
  private current: HelperStatus;

  constructor(config: HelperConfig) {
    super();
    this.config = config;
    this.current = {
      state: "stopped",
      pid: null,
      version: null,
      lastError: null,
      restarts: 0,
      nextRestartInMs: null,
      connectedAt: null,
      hotkey: null,
      autoDetect: null,
      strategy: config.selection.strategy,
    };
  }

  get status(): HelperStatus {
    return this.current;
  }

  start(): void {
    this.stopping = false;
    this.clearRestart();
    if (this.child) return;

    const executable = this.findExecutable();
    if (!executable) {
      this.update({
        state: "unavailable",
        lastError: app.isPackaged
          ? "A part of TypeEase AI is missing. Install TypeEase AI again."
          : "Native helper not built. Run `npm run native:build`.",
      });
      logger.warn("Native helper executable not found");
      return;
    }

    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(executable, ["--parent-pid", String(process.pid)], {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      this.onFailure(`Failed to start helper: ${String(error)}`);
      return;
    }

    this.child = child;
    this.update({
      state: "starting",
      pid: child.pid ?? null,
      nextRestartInMs: null,
      hotkey: null,
      autoDetect: null,
    });
    logger.info("Native helper starting", { pid: child.pid });

    this.rpc = new RpcClient(child.stdin, child.stdout, {
      onNotification: (method, params) => this.onNotification(method, params),
      onProtocolError: (message) => logger.warn(`[agent] ${message}`),
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      for (const line of chunk.split(/\r?\n/).filter(Boolean))
        logger.warn("[agent:stderr]", { line: line.slice(0, 300) });
    });
    child.stdin.on("error", () => undefined); // EPIPE when the helper dies; handled by "exit".
    child.on("error", (error) => this.onFailure(`Helper process error: ${error.message}`));
    child.on("exit", (code, signal) => this.onExit(child, code, signal));

    this.readyTimer = setTimeout(() => {
      this.kill("Helper did not report ready in time");
    }, READY_TIMEOUT_MS);
  }

  /** Stop the helper and prevent restarts. Resolves when the process has exited. */
  async stop(): Promise<void> {
    this.stopping = true;
    this.clearRestart();
    this.clearTimers();
    await this.writes.drain();
    const child = this.child;
    if (!child) {
      this.update({ state: "stopped", pid: null });
      return;
    }

    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    try {
      await this.rpc?.request(HelperMethods.SHUTDOWN, undefined, ShutdownResultSchema, 1_000);
    } catch {
      // Ignore: we kill it below if it does not exit.
    }
    child.stdin.end();
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 1_500));
    await Promise.race([exited, timeout]);
    if (this.child === child && child.exitCode === null) {
      child.kill();
      await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, 1_000))]);
    }
  }

  /** Synchronous last-resort kill (process "exit" handler). */
  killNow(): void {
    this.stopping = true;
    this.child?.kill();
  }

  async restart(): Promise<void> {
    await this.stop();
    this.consecutiveFailures = 0;
    this.start();
  }

  async configure(config: HelperConfig): Promise<void> {
    this.config = config;
    this.update({ strategy: config.selection.strategy });
    if (this.current.state === "connected") await this.queueConfig(() => this.pushConfig());
  }

  async changeCaptureShortcut(accelerator: string, commit: () => void): Promise<string | null> {
    return this.writes.track(this.queueConfig(async () => {
      const rpc = this.rpc;
      if (this.stopping || !rpc || this.current.state !== "connected") {
        return "TypeEase AI is still starting. Try again in a moment.";
      }
      const enabled = this.config.hotkey.enabled;
      const probe = !enabled;
      let status: HotkeyStatus;
      try {
        status = await rpc.request(HelperMethods.CAPTURE_HOTKEY, { accelerator, probe }, HotkeyStatusSchema, 4_000);
      } catch (error) {
        logger.warn("Capture shortcut check failed", { error: String(error) });
        await this.restoreCaptureConfig(rpc);
        return "The shortcut could not be checked. Try again.";
      }
      if (!status.registered || status.accelerator !== accelerator) {
        return status.error ?? "Windows could not register this shortcut. Choose another combination.";
      }

      if (this.stopping || rpc !== this.rpc || enabled !== this.config.hotkey.enabled) {
        await this.restoreCaptureConfig(rpc);
        return "Something changed while saving. Try again.";
      }
      try {
        commit();
      } catch (error) {
        logger.warn("Capture shortcut could not be saved", { error: String(error) });
        if (!probe) await this.restoreCaptureConfig(rpc);
        return "The capture shortcut could not be saved. Try again.";
      }
      this.config = { ...this.config, hotkey: { ...this.config.hotkey, accelerator } };
      if (!probe) this.update({ hotkey: status });
      return null;
    }));
  }

  private queueConfig<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.configQueue.then(operation);
    this.configQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async restoreCaptureConfig(rpc: RpcClient): Promise<void> {
    if (this.rpc !== rpc) return;
    try {
      await this.pushConfig();
    } catch (error) {
      logger.warn("Restoring the capture shortcut failed", { error: String(error) });
    }
  }

  async capture(trigger: "button" | "debug"): Promise<SelectionDetected> {
    if (!this.rpc || this.current.state !== "connected") throw new Error("Native helper is not connected");
    return this.rpc.request(HelperMethods.SELECTION_CAPTURE, { trigger }, SelectionDetectedSchema, 6_000);
  }

  /** Copy text the user explicitly asked to copy (popup Copy button). */
  async copyText(text: string, dictation = false): Promise<boolean> {
    if (this.stopping || !this.rpc || this.current.state !== "connected") return false;
    const result = await this.writes.track(this.rpc.request(
      HelperMethods.CLIPBOARD_COPY,
      { text, ...(dictation && text.length > 100000 && { dictation: true }) },
      ClipboardCopyResultSchema,
      4_000,
    ));
    return result.copied;
  }

  async voiceGesture(shortcut: string, session?: string, finish = false, lockShortcut?: string) {
    if (this.stopping || !this.rpc || this.current.state !== "connected") return "unknown" as const;
    return this.rpc.request("voice.gesture", { shortcut, ...(session && { session }), ...(finish && { finish }), ...(lockShortcut !== undefined && { lockShortcut }) }, VoiceGestureSchema, 800);
  }
  async beginVoice(session: string, shortcut: string, autoInsert: boolean, diagnostics?: boolean, handsFree?: boolean, minutes?: number) {
    if (this.stopping || !this.rpc || this.current.state !== "connected") throw new Error("Native helper unavailable");
    return this.rpc.request("voice.begin", {
      session, shortcut, autoInsert, ...(minutes && { minutes }), ...(handsFree && { handsFree: true }), ...(diagnostics && { diagnostics: true }),
    }, NativeVoiceBeginSchema, 3000);
  }
  async cancelVoice(session: string): Promise<void> {
    if (this.rpc) await this.rpc.request("voice.cancel", { session }, z.object({ ok: z.boolean() }).strict(), 2000);
  }
  async insertVoice(session: string, text: string) {
    if (this.stopping || !this.rpc || this.current.state !== "connected") return { inserted: false, reason: "helper-unavailable" };
    return this.writes.track(this.rpc.request("voice.insert", { session, text }, NativeVoiceInsertSchema, 15_000));
  }

  /** Give keyboard focus to `to`. The helper refuses unless `from` has it now and one of the two is our own window. */
  async moveFocus(from: string, to: string, toPid: number): Promise<WindowFocusResult> {
    if (this.stopping || !this.rpc || this.current.state !== "connected") return { moved: false, reason: "helper-unavailable" };
    return this.rpc.request(HelperMethods.WINDOW_FOCUS, { from, to, toPid }, WindowFocusResultSchema, 4_000);
  }

  async replaceText(request: TextReplaceRequest): Promise<TextReplaceResult> {
    if (this.stopping || !this.rpc || this.current.state !== "connected") {
      return { outcome: "failed", reason: "helper-unavailable" };
    }
    return this.writes.track(this.rpc.request(HelperMethods.TEXT_REPLACE, request, TextReplaceResultSchema, 8_000));
  }

  // ---------------------------------------------------------------------------

  private findExecutable(): string | null {
    const candidates = helperExecutableCandidates({
      isPackaged: app.isPackaged,
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
      override: process.env.TYPEEASE_AGENT_PATH,
    });
    return candidates.find((candidate) => existsSync(candidate)) ?? null;
  }

  private onNotification(method: string, params: unknown): void {
    const parse = <S extends z.ZodTypeAny>(schema: S): z.infer<S> | null => {
      const parsed = schema.safeParse(params);
      if (!parsed.success) logger.warn("[agent] Invalid notification payload", { method });
      return parsed.success ? parsed.data : null;
    };

    switch (method) {
      case "voice.phase": {
        const phase = parse(NativeVoiceEventSchema);
        if (phase) this.emit("voice-phase", phase);
        break;
      }
      case HelperMethods.READY: {
        const ready = parse(NotificationSchemas[HelperMethods.READY]);
        if (ready) void this.onReady(ready);
        break;
      }
      case HelperMethods.LOG: {
        const log = parse(NotificationSchemas[HelperMethods.LOG]);
        if (log) logger[log.level](`[agent] ${log.message}`, log.data);
        break;
      }
      case HelperMethods.SELECTION_DETECTED: {
        const capture = parse(NotificationSchemas[HelperMethods.SELECTION_DETECTED]);
        if (capture) this.emit("selection-detected", capture);
        break;
      }
      case HelperMethods.SELECTION_AVAILABLE: {
        const available = parse(NotificationSchemas[HelperMethods.SELECTION_AVAILABLE]);
        if (available) this.emit("selection-available", available);
        break;
      }
      case HelperMethods.POINTER_DOWN: {
        const pointer = parse(NotificationSchemas[HelperMethods.POINTER_DOWN]);
        if (pointer) this.emit("pointer-down", pointer);
        break;
      }
      case HelperMethods.SELECTION_PROBE: {
        const probe = parse(NotificationSchemas[HelperMethods.SELECTION_PROBE]);
        if (probe) this.emit("selection-probe", probe);
        break;
      }
      case HelperMethods.FOREGROUND_CHANGED: {
        const foreground = parse(NotificationSchemas[HelperMethods.FOREGROUND_CHANGED]);
        if (foreground) this.emit("foreground-changed", foreground);
        break;
      }
      default:
        logger.warn("[agent] Unknown notification", { method: method.slice(0, 64) });
    }
  }

  private async onReady(ready: z.infer<(typeof NotificationSchemas)["ready"]>): Promise<void> {
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.readyTimer = null;
    if (ready.protocolVersion !== PROTOCOL_VERSION) {
      this.kill(`Helper protocol ${ready.protocolVersion} is not supported (expected ${PROTOCOL_VERSION})`);
      return;
    }

    this.update({ version: ready.version });
    try {
      await this.queueConfig(() => this.pushConfig());
    } catch (error) {
      this.kill(`Configuring the helper failed: ${String(error)}`);
      return;
    }

    this.update({ state: "connected", connectedAt: Date.now(), lastError: null });
    logger.info("Native helper connected", { pid: ready.pid, version: ready.version });
    this.missedPings = 0;
    this.pingTimer = setInterval(() => void this.ping(), PING_INTERVAL_MS);
    this.stableTimer = setTimeout(() => {
      this.consecutiveFailures = 0;
    }, STABLE_AFTER_MS);
  }

  private async pushConfig(): Promise<void> {
    if (!this.rpc) return;
    const result = await this.rpc.request(
      HelperMethods.CONFIG_UPDATE,
      this.config,
      ConfigUpdateResultSchema,
      4_000,
    );
    this.update({
      hotkey: result.hotkey as HotkeyStatus,
      autoDetect: result.autoDetect as AutoDetectStatus,
      strategy: result.strategy,
    });
    if (result.hotkey.enabled && !result.hotkey.registered) {
      logger.warn("Selection hotkey not registered", { errorCode: result.hotkey.errorCode });
    }
  }

  private async ping(): Promise<void> {
    if (!this.rpc) return;
    try {
      await this.rpc.request(HelperMethods.PING, undefined, PingResultSchema, PING_TIMEOUT_MS);
      this.missedPings = 0;
    } catch {
      this.missedPings += 1;
      logger.warn("Native helper missed a health check", { missed: this.missedPings });
      if (this.missedPings >= MAX_MISSED_PINGS) this.kill("Helper stopped responding");
    }
  }

  private kill(reason: string): void {
    logger.warn("Stopping unresponsive native helper", { reason });
    this.update({ lastError: reason });
    this.child?.kill();
  }

  private onExit(
    child: ChildProcessWithoutNullStreams,
    code: number | null,
    signal: NodeJS.Signals | null,
  ): void {
    if (this.child !== child) return;
    this.child = null;
    this.rpc?.close("helper exited");
    this.rpc = null;
    this.clearTimers();

    if (this.stopping) {
      logger.info("Native helper stopped", { code });
      this.update({ state: "stopped", pid: null, hotkey: null, autoDetect: null, connectedAt: null });
      return;
    }
    this.onFailure(`Helper exited unexpectedly (code ${code ?? "none"}${signal ? `, ${signal}` : ""})`);
  }

  private onFailure(reason: string): void {
    this.child = null;
    this.consecutiveFailures += 1;
    logger.error("Native helper failure", { reason, consecutiveFailures: this.consecutiveFailures });

    if (this.consecutiveFailures > MAX_RESTARTS_BEFORE_GIVING_UP) {
      this.update({
        state: "failed",
        pid: null,
        lastError: reason,
        nextRestartInMs: null,
        hotkey: null,
        autoDetect: null,
      });
      return;
    }

    const delay = restartDelayMs(this.consecutiveFailures);
    this.update({
      state: "disconnected",
      pid: null,
      lastError: reason,
      nextRestartInMs: delay,
      hotkey: null,
      autoDetect: null,
      connectedAt: null,
    });
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.update({ restarts: this.current.restarts + 1 });
      this.start();
    }, delay);
  }

  private clearTimers(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.readyTimer) clearTimeout(this.readyTimer);
    if (this.stableTimer) clearTimeout(this.stableTimer);
    this.pingTimer = this.readyTimer = this.stableTimer = null;
  }

  private clearRestart(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  private update(patch: Partial<HelperStatus>): void {
    this.current = { ...this.current, ...patch };
    this.emit("status", this.current);
  }
}
