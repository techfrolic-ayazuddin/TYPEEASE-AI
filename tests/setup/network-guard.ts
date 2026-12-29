/**
 * Fail-closed network isolation for the offline suite.
 *
 * Every TCP/TLS connection, UDP datagram and DNS lookup made inside a test worker passes through here.
 * Loopback is allowed (local mock servers). Anything else is refused before a packet leaves the machine
 * AND fails the test that caused it, even when the code under test swallowed the error.
 * Live tests opt out explicitly with RUN_LIVE_AI_TESTS=1.
 */
import dgram from "node:dgram";
import dns from "node:dns";
import net from "node:net";
import { afterAll, afterEach } from "vitest";

const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|::1|0:0:0:0:0:0:0:1|::ffff:127(?:\.\d{1,3}){3})$/i;
export const live = process.env.RUN_LIVE_AI_TESTS === "1";
const blocked: string[] = [];

export class BlockedNetworkError extends Error {
  readonly code = "ERR_TEST_NETWORK_BLOCKED";
  constructor(host: string) {
    super(`Offline test tried to reach "${host}". Use a local mock.`);
    this.name = "BlockedNetworkError";
  }
}

export function isLoopback(host: string | undefined): boolean {
  // Node treats a missing host as localhost.
  return !host || LOOPBACK.test(host.replace(/^\[|\]$/g, ""));
}

/** Host names refused since the last call. A test that provokes a block on purpose must drain it. */
export function takeBlockedHosts(): string[] {
  return blocked.splice(0);
}

function refuse(host: string): BlockedNetworkError {
  blocked.push(host);
  return new BlockedNetworkError(host);
}

function hostOf(args: unknown[]): string | undefined {
  const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
  if (first && typeof first === "object") {
    const options = first as { path?: string; host?: string };
    return options.path ? undefined : options.host; // A named pipe / unix socket is local.
  }
  if (typeof first === "string" && !/^\d+$/.test(first)) return undefined; // Pipe path.
  return typeof args[1] === "string" ? args[1] : undefined;
}

if (!live) {
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const host = hostOf(args);
    if (!isLoopback(host)) {
      const error = refuse(host!);
      // Clients attach their error listeners right after connect() returns.
      setImmediate(() => this.destroy(error));
      return this;
    }
    return (connect as (...a: unknown[]) => net.Socket).apply(this, args);
  } as typeof connect;

  const lookup = dns.lookup;
  const guarded = (host: string, ...rest: unknown[]) => {
    if (isLoopback(host)) return (lookup as unknown as (...a: unknown[]) => void)(host, ...rest);
    const callback = rest.at(-1);
    const error = refuse(host);
    if (typeof callback === "function") process.nextTick(callback as (e: Error) => void, error);
    else throw error;
  };
  dns.lookup = guarded as unknown as typeof dns.lookup;
  dns.promises.lookup = (async (host: string, ...rest: unknown[]) => {
    if (!isLoopback(host)) throw refuse(host);
    return new Promise((resolve, reject) =>
      (lookup as unknown as (...a: unknown[]) => void)(host, ...(rest as object[]), (e: Error | null, address: string, family: number) =>
        e ? reject(e) : resolve({ address, family }),
      ),
    );
  }) as unknown as typeof dns.promises.lookup;

  const send = dgram.Socket.prototype.send;
  dgram.Socket.prototype.send = function (this: dgram.Socket, ...args: unknown[]) {
    const host = args.find((a, i) => i > 0 && typeof a === "string") as string | undefined;
    if (!isLoopback(host)) throw refuse(host!);
    return (send as (...a: unknown[]) => void).apply(this, args);
  } as typeof send;
}

function assertOffline(): void {
  const hosts = takeBlockedHosts();
  if (hosts.length) throw new Error(`Unauthorized outbound request(s): ${[...new Set(hosts)].join(", ")}`);
}
afterEach(assertOffline);
afterAll(assertOffline);
