import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  MAX_LINE_LENGTH,
  RpcClient,
  RpcClosedError,
  RpcError,
  RpcTimeoutError,
} from "../../src/main/helper/rpc-client";

function setup() {
  const toHelper = new PassThrough();
  const fromHelper = new PassThrough();
  const notifications: Array<[string, unknown]> = [];
  const errors: string[] = [];
  const client = new RpcClient(toHelper, fromHelper, {
    onNotification: (method, params) => notifications.push([method, params]),
    onProtocolError: (message) => errors.push(message),
  });
  const sent: Array<Record<string, unknown>> = [];
  toHelper.on("data", (chunk: Buffer) => {
    for (const line of chunk.toString("utf8").split("\n").filter(Boolean)) sent.push(JSON.parse(line));
  });
  const reply = (line: string) => fromHelper.write(line + "\n");
  return { client, sent, reply, notifications, errors, fromHelper };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
const Result = z.object({ pong: z.literal(true) });

describe("RpcClient", () => {
  it("sends newline-delimited JSON-RPC 2.0 requests with increasing ids", async () => {
    const { client, sent } = setup();
    void client.request("ping", undefined, Result, 1000).catch(() => undefined);
    void client.request("config.update", { a: 1 }, Result, 1000).catch(() => undefined);
    await tick();
    expect(sent).toEqual([
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", id: 2, method: "config.update", params: { a: 1 } },
    ]);
  });

  it("matches responses to requests by id, in any order", async () => {
    const { client, reply } = setup();
    const first = client.request("a", undefined, z.number(), 1000);
    const second = client.request("b", undefined, z.number(), 1000);
    reply('{"jsonrpc":"2.0","id":2,"result":20}');
    reply('{"jsonrpc":"2.0","id":1,"result":10}');
    await expect(first).resolves.toBe(10);
    await expect(second).resolves.toBe(20);
    expect(client.pendingCount).toBe(0);
  });

  it("handles messages split across chunks and several messages in one chunk", async () => {
    const { client, fromHelper, notifications } = setup();
    const pending = client.request("ping", undefined, Result, 1000);
    fromHelper.write('{"jsonrpc":"2.0","id":1,"res');
    fromHelper.write(
      'ult":{"pong":true}}\n{"jsonrpc":"2.0","method":"log","params":{"level":"info","message":"x"}}\r\n',
    );
    await expect(pending).resolves.toEqual({ pong: true });
    expect(notifications).toEqual([["log", { level: "info", message: "x" }]]);
  });

  it("decodes multi-byte UTF-8 split across chunks", async () => {
    const { client, fromHelper } = setup();
    const pending = client.request("t", undefined, z.string(), 1000);
    const bytes = Buffer.from('{"jsonrpc":"2.0","id":1,"result":"नमस्ते"}\n', "utf8");
    fromHelper.write(bytes.subarray(0, 40));
    fromHelper.write(bytes.subarray(40));
    await expect(pending).resolves.toBe("नमस्ते");
  });

  it("rejects with RpcError on JSON-RPC errors", async () => {
    const { client, reply } = setup();
    const pending = client.request("x", undefined, Result, 1000);
    reply('{"jsonrpc":"2.0","id":1,"error":{"code":-32602,"message":"bad params"}}');
    await expect(pending).rejects.toMatchObject({ name: "RpcError", code: -32602, message: "bad params" });
  });

  it("rejects results that do not match the expected schema", async () => {
    const { client, reply } = setup();
    const pending = client.request("ping", undefined, Result, 1000);
    reply('{"jsonrpc":"2.0","id":1,"result":{"pong":"yes"}}');
    await expect(pending).rejects.toBeInstanceOf(RpcError);
  });

  it("times out requests without a response", async () => {
    vi.useFakeTimers();
    try {
      const { client } = setup();
      const pending = client.request("slow", undefined, Result, 2000);
      vi.advanceTimersByTime(2001);
      await expect(pending).rejects.toBeInstanceOf(RpcTimeoutError);
      expect(client.pendingCount).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports malformed and unexpected input without crashing", async () => {
    const { client, reply, errors, notifications } = setup();
    reply("not json");
    reply('{"jsonrpc":"1.0","method":"x"}');
    reply('{"jsonrpc":"2.0","id":99,"result":1}');
    await tick();
    expect(errors).toHaveLength(3);
    expect(notifications).toHaveLength(0);
    // Still works afterwards.
    const pending = client.request("ping", undefined, Result, 1000);
    reply('{"jsonrpc":"2.0","id":1,"result":{"pong":true}}');
    await expect(pending).resolves.toEqual({ pong: true });
  });

  it("never includes raw line content in protocol errors", async () => {
    const { reply, errors } = setup();
    reply("secret selected text that is not json");
    await tick();
    expect(errors.join(" ")).not.toContain("secret");
  });

  it("discards oversized messages", async () => {
    const { fromHelper, errors } = setup();
    fromHelper.write("x".repeat(MAX_LINE_LENGTH + 10));
    await tick();
    expect(errors).toEqual(["Discarded an oversized message from the helper"]);
  });

  it("rejects pending and future requests when the stream ends", async () => {
    const { client, fromHelper } = setup();
    const pending = client.request("ping", undefined, Result, 1000);
    fromHelper.end();
    await expect(pending).rejects.toBeInstanceOf(RpcClosedError);
    await expect(client.request("ping", undefined, Result, 1000)).rejects.toBeInstanceOf(RpcClosedError);
  });
});
