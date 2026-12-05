/**
 * TypeEase AI - JSON-RPC 2.0 client over newline-delimited JSON streams (the helper's stdin/stdout).
 * Validates every incoming line, matches responses to request ids, enforces timeouts.
 */
import { StringDecoder } from "node:string_decoder";
import type { Readable, Writable } from "node:stream";
import type { z } from "zod";
import { IncomingMessageSchema } from "./protocol";

export const MAX_LINE_LENGTH = 1_000_000;

export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = "RpcError";
  }
}

export class RpcTimeoutError extends Error {
  constructor(
    readonly method: string,
    timeoutMs: number,
  ) {
    super(`${method} timed out after ${timeoutMs} ms`);
    this.name = "RpcTimeoutError";
  }
}

export class RpcClosedError extends Error {
  constructor(reason: string) {
    super(`Helper connection closed: ${reason}`);
    this.name = "RpcClosedError";
  }
}

interface Pending {
  method: string;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export interface RpcClientOptions {
  onNotification: (method: string, params: unknown) => void;
  /** Malformed or unexpected input. Never includes the raw line (it could contain selected text). */
  onProtocolError: (message: string) => void;
}

export class RpcClient {
  private readonly pending = new Map<number, Pending>();
  private readonly decoder = new StringDecoder("utf8");
  private buffer = "";
  private nextId = 1;
  private closed: string | null = null;

  constructor(
    private readonly input: Writable,
    output: Readable,
    private readonly options: RpcClientOptions,
  ) {
    output.on("data", (chunk: Buffer) => this.onData(chunk));
    output.on("end", () => this.close("stdout ended"));
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  request<S extends z.ZodTypeAny>(
    method: string,
    params: unknown,
    schema: S,
    timeoutMs: number,
  ): Promise<z.infer<S>> {
    if (this.closed) return Promise.reject(new RpcClosedError(this.closed));
    const id = this.nextId++;
    return new Promise<z.infer<S>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new RpcTimeoutError(method, timeoutMs));
      }, timeoutMs);
      this.pending.set(id, {
        method,
        timer,
        reject,
        resolve: (value) => {
          const parsed = schema.safeParse(value);
          if (parsed.success) resolve(parsed.data);
          else reject(new RpcError(-32603, `Invalid ${method} result from helper`));
        },
      });
      const message = JSON.stringify(
        params === undefined ? { jsonrpc: "2.0", id, method } : { jsonrpc: "2.0", id, method, params },
      );
      this.input.write(message + "\n", (error) => {
        if (error) this.settle(id, undefined, new RpcClosedError(error.message));
      });
    });
  }

  /** Reject all pending requests; further requests fail immediately. */
  close(reason: string): void {
    if (this.closed) return;
    this.closed = reason;
    for (const [id] of this.pending) this.settle(id, undefined, new RpcClosedError(reason));
  }

  private onData(chunk: Buffer): void {
    this.buffer += this.decoder.write(chunk);
    let newline: number;
    while ((newline = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, "");
      this.buffer = this.buffer.slice(newline + 1);
      if (line.length > 0) this.handleLine(line);
    }
    if (this.buffer.length > MAX_LINE_LENGTH) {
      this.buffer = "";
      this.options.onProtocolError("Discarded an oversized message from the helper");
    }
  }

  private handleLine(line: string): void {
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      this.options.onProtocolError("Helper wrote a line that is not valid JSON");
      return;
    }
    const parsed = IncomingMessageSchema.safeParse(json);
    if (!parsed.success) {
      this.options.onProtocolError("Helper wrote a message that is not valid JSON-RPC 2.0");
      return;
    }
    const message = parsed.data;
    if ("method" in message) {
      this.options.onNotification(message.method, message.params);
      return;
    }
    if (typeof message.id !== "number" || !this.pending.has(message.id)) {
      this.options.onProtocolError("Helper sent a response for an unknown request id");
      return;
    }
    if ("error" in message)
      this.settle(message.id, undefined, new RpcError(message.error.code, message.error.message));
    else this.settle(message.id, message.result);
  }

  private settle(id: number, result: unknown, error?: Error): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    if (error) pending.reject(error);
    else pending.resolve(result);
  }
}
