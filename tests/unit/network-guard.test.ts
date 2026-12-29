import { createServer, type Server } from "node:http";
import { request } from "node:https";
import dns from "node:dns";
import net, { type AddressInfo } from "node:net";
import OpenAI from "openai";
import { afterEach, describe, expect, it } from "vitest";
import { isLoopback, live, takeBlockedHosts } from "../setup/network-guard";

let server: Server | undefined;
afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())));

describe.skipIf(live)("offline network guard", () => {
  it("lets a local mock server answer", async () => {
    server = createServer((_req, res) => res.end("local"));
    await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe("local");
    expect(takeBlockedHosts()).toEqual([]);
  });

  it("refuses global fetch, node:https, raw sockets and DNS for real provider hosts", async () => {
    await expect(fetch("https://api.openai.com/v1/models")).rejects.toThrow();
    expect(takeBlockedHosts()).toContain("api.openai.com");

    await expect(
      new Promise((resolve, reject) => request("https://api.groq.com/openai/v1/models", resolve).on("error", reject).end()),
    ).rejects.toThrow(/Offline test/);
    expect(takeBlockedHosts()).toContain("api.groq.com");

    await expect(
      new Promise((resolve, reject) => net.connect(443, "203.0.113.7", () => resolve(1)).on("error", reject)),
    ).rejects.toThrow(/Offline test/);
    expect(takeBlockedHosts()).toEqual(["203.0.113.7"]);

    await expect(dns.promises.lookup("openrouter.ai")).rejects.toThrow(/Offline test/);
    expect(takeBlockedHosts()).toEqual(["openrouter.ai"]);
  });

  it("records an attempt that the code under test swallowed, so the test would still fail", async () => {
    const client = new OpenAI({ apiKey: "synthetic-offline-only", maxRetries: 0 });
    await client.models.list().catch(() => undefined);
    expect(takeBlockedHosts()).toContain("api.openai.com");
  });

  it("recognizes only loopback as local", () => {
    for (const host of [undefined, "localhost", "127.0.0.1", "127.8.9.1", "::1", "[::1]"]) expect(isLoopback(host)).toBe(true);
    for (const host of ["127.0.0.1.evil.test", "localhost.evil.test", "10.0.0.1", "0.0.0.0", "api.x.ai"])
      expect(isLoopback(host)).toBe(false);
  });
});
