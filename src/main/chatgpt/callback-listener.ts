/**
 * TypeEase AI - Temporary loopback listener for one browser sign-in (RFC 8252).
 *
 * Bound to 127.0.0.1 on a free port, alive only while a sign-in is open. It accepts one top-level browser
 * navigation to /auth/callback that carries the state of this attempt. Every other request is refused and changes
 * nothing, so a stray or hostile local request can neither finish nor stop a sign-in.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { CALLBACK_PATH, ChatGptError, NEW_CLIENT, sameSecret } from "./protocol";

export type CallbackResult = { code: string; clientId?: string } | { error: string };

export interface CallbackListener {
  redirectUri: string;
  /** Rejects with the reason of `signal` when the attempt ends first. */
  result: Promise<CallbackResult>;
  close(): void;
}

const PRINTABLE = /^[\x21-\x7e]+$/;
const READ = ["state", "code", "error", "client_id", "iss"] as const;

/** Undefined when the parameters are not a usable answer to this attempt. */
export function readCallback(query: URLSearchParams, state: string, issuer: string): CallbackResult | undefined {
  // A repeated parameter is ambiguous: another program may read the other value.
  if (READ.some((name) => query.getAll(name).length > 1)) return undefined;
  const [returned, code, error, clientId, iss] = READ.map((name) => query.get(name));
  if (!returned || !sameSecret(returned, state)) return undefined;
  // RFC 9207. OpenAI's discovery document announces `iss`, its callback example does not show it.
  if (iss !== null && iss !== issuer) return undefined;
  if (error !== null) return code === null ? { error } : undefined;
  if (!code || code.length > 4096 || !PRINTABLE.test(code)) return undefined;
  if (clientId === null) return { code };
  if (clientId === NEW_CLIENT || clientId.length > 256 || !PRINTABLE.test(clientId)) return undefined;
  return { code, clientId };
}

const page = (title: string, text: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title>` +
  `<body style="font:16px/1.5 system-ui;margin:15vh auto;max-width:32rem;padding:0 1rem;color-scheme:light dark">` +
  `<h1 style="font-size:1.4rem">${title}</h1><p>${text}</p>`;

/** Fixed texts only: nothing from the request is ever written into a page. */
const PAGES = {
  received: page("Go back to TypeEase AI", "Your browser is done. TypeEase AI finishes the sign-in. You can close this tab."),
  declined: page("Sign-in was not finished", "Nothing was connected. You can close this tab and go back to TypeEase AI."),
  invalid: page("This sign-in link cannot be used", "It is old or incomplete. Go back to TypeEase AI and sign in again."),
};

function reply(response: ServerResponse, status: number, body: string, done?: () => void): void {
  response.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    connection: "close",
  });
  response.end(body, done);
}

/** Browsers mark images, frames and scripts. Only a page the user is looking at may answer. */
const isPageVisit = ({ headers }: IncomingMessage) =>
  (headers["sec-fetch-mode"] ?? "navigate") === "navigate" && (headers["sec-fetch-dest"] ?? "document") === "document";

export async function listenForCallback(
  state: string,
  issuer: string,
  signal: AbortSignal,
): Promise<CallbackListener> {
  signal.throwIfAborted();
  let settle!: (result: CallbackResult) => void;
  let fail!: (reason: unknown) => void;
  const result = new Promise<CallbackResult>((resolve, reject) => ((settle = resolve), (fail = reject)));
  // The caller may still be opening the browser when the attempt ends.
  result.catch(() => undefined);
  let origin = "";
  let answered = false;

  const server = createServer({ maxHeaderSize: 16_384, requestTimeout: 10_000 }, (request, response) => {
    request.resume();
    let url: URL;
    try {
      url = new URL(request.url ?? "", origin);
    } catch {
      return reply(response, 400, PAGES.invalid);
    }
    // The Host check stops a web page that points its own domain at 127.0.0.1.
    if (`http://${request.headers.host}` !== origin || url.origin !== origin) return reply(response, 400, PAGES.invalid);
    if (url.pathname !== CALLBACK_PATH) return reply(response, 404, PAGES.invalid);
    if (request.method !== "GET") return reply(response, 405, PAGES.invalid);
    if (answered) return reply(response, 410, PAGES.invalid);
    const callback = isPageVisit(request) ? readCallback(url.searchParams, state, issuer) : undefined;
    if (!callback) return reply(response, 400, PAGES.invalid);
    answered = true;
    reply(response, 200, "code" in callback ? PAGES.received : PAGES.declined, close);
    settle(callback);
  });

  const aborted = () => {
    fail(signal.reason);
    close();
    server.closeAllConnections();
  };
  function close(): void {
    signal.removeEventListener("abort", aborted);
    server.close();
    server.closeIdleConnections();
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", () => reject(new ChatGptError("listener-failed")));
    server.listen({ host: "127.0.0.1", port: 0, exclusive: true }, resolve);
  });
  // A late socket error must not become an uncaught exception.
  server.on("error", () => undefined);
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  if (signal.aborted) {
    server.close();
    throw signal.reason;
  }
  signal.addEventListener("abort", aborted, { once: true });
  return { redirectUri: origin + CALLBACK_PATH, result, close };
}
