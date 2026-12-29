import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatGptError, NEW_CLIENT } from "../../src/main/chatgpt/protocol";
import type { ChatGptProblem, ChatGptState } from "../../src/shared/chatgpt";
import { ALL_SCOPES, ChatGptStandIn, createBench, IDENTITY_SCOPES, visit, type Bench } from "../support/chatgpt-standin";

const HOUR = 3_600_000;
let service: ChatGptStandIn;
let bench: Bench;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  service = await new ChatGptStandIn().start();
  bench = createBench(service);
});
afterEach(async () => {
  vi.useRealTimers();
  await service.stop();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const saved = (b: Bench = bench) => {
  const content = b.vault.load();
  if (content.kind !== "account") throw new Error(`vault is ${content.kind}`);
  return content.account;
};
const statuses = () => bench.states.map((state) => state.status);
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true), { interval: 5 });
const signedIn = async (b: Bench = bench) => {
  const state = await b.account.connect();
  expect(state.status).toBe("connected");
  return state;
};
const problemOf = (work: Promise<unknown>): Promise<ChatGptProblem | "none"> =>
  work.then(
    () => "none" as const,
    (error: ChatGptError) => error.problem,
  );
const callbackUrl = (index = -1) => service.visits.at(index)!.searchParams.get("redirect_uri")!;

describe("first sign-in", () => {
  it("closes all 50 mock callback listeners and disconnects cleanly", async () => {
    for (let i = 0; i < 50; i++) {
      await signedIn();
      expect((await visit(callbackUrl())).status).toBe(0);
      await bench.account.disconnect();
      expect(bench.account.state.status).toBe("disconnected");
    }
  }, 30000);

  it("registers, checks the account and saves the sign-in", async () => {
    expect(bench.account.state).toEqual({ available: true, status: "disconnected", planPermission: false });
    const state = await signedIn();
    expect(state).toEqual({
      available: true,
      status: "connected",
      account: { email: "person@example.com", name: "Sample Person" },
      planPermission: true,
    });
    expect(statuses()).toEqual(["connecting", "awaiting-browser", "connecting", "connected"]);
    expect(service.paths()).toEqual(["/token", "/keys"]);
    expect(service.visits[0].searchParams.get("client_id")).toBe(NEW_CLIENT);
    expect(saved()).toMatchObject({ clientId: expect.stringMatching(/^oaiapp_/), subject: "user-1", ended: false });
    expect(saved().tokens?.scopes).toEqual(ALL_SCOPES.split(" "));
    expect((await bench.pages[0]).status).toBe(200);
  });

  it("proves possession with PKCE: the verifier appears only in the exchange and fits the challenge", async () => {
    await signedIn();
    const { form } = service.requests[0];
    expect(form.code_verifier).toMatch(/^[\w-]{43}$/);
    expect(bench.opened[0]).not.toContain(form.code_verifier);
    expect(form).not.toHaveProperty("client_secret");
    expect(form.redirect_uri).toBe(callbackUrl());
    // The stand-in refuses a wrong verifier, as OpenAI must. Replace the challenge to prove that it does.
    const other = createBench(service);
    const approve = service.approve.bind(service);
    service.approve = (url, choice) => approve(url.replace(/code_challenge=[\w-]{43}/, `code_challenge=${"A".repeat(43)}`), choice);
    expect(await other.account.connect()).toMatchObject({ status: "error", problem: "code-rejected" });
  });

  it("uses new one-time values for every attempt", async () => {
    await signedIn();
    await signedIn();
    for (const name of ["state", "nonce", "code_challenge"])
      expect(new Set(service.visits.map((url) => url.searchParams.get(name))).size).toBe(2);
  });

  it("closes the listener when the sign-in is over", async () => {
    await signedIn();
    expect((await visit(callbackUrl())).status).toBe(0);
  });
});

describe("signing in again", () => {
  it("reuses the registration, the host ID and the known address", async () => {
    await signedIn();
    const first = saved();
    await signedIn();
    const [one, two] = service.visits.map((url) => url.searchParams);
    expect(two.get("client_id")).toBe(first.clientId);
    expect(two.get("ext_agent_host_id")).toBe(one.get("ext_agent_host_id"));
    expect(two.get("login_hint")).toBe("person@example.com");
    expect(two.has("agent_name_hint")).toBe(false);
    expect(two.has("prompt")).toBe(false);
    expect(saved().clientId).toBe(first.clientId);
    expect(saved().tokens?.access).not.toBe(first.tokens?.access);
  });

  it("keeps the saved sign-in when a different account is chosen", async () => {
    await signedIn();
    const before = saved();
    bench.choices = [{ subject: "user-2", email: "other@example.com" }];
    const state = await bench.account.connect();
    expect(state).toMatchObject({ status: "connected", problem: "account-mismatch", account: { email: "person@example.com" } });
    expect(saved()).toEqual(before);
  });

  it("refuses an answer that names another registration", async () => {
    await signedIn();
    const before = saved();
    bench.choices = [{ callback: (url) => url.searchParams.set("client_id", "oaiapp_other") }];
    expect((await bench.account.connect()).problem).toBe("account-mismatch");
    expect(saved()).toEqual(before);
    expect(service.paths()).toEqual(["/token", "/keys"]);
  });

  it("keeps the saved sign-in when the new one is cancelled, declined or fails", async () => {
    await signedIn();
    const before = saved();
    bench.choices = [{ deny: true }];
    expect(await bench.account.connect()).toMatchObject({ status: "connected", problem: "access-denied" });
    service.answers["/token"] = [{ status: 500 }];
    bench.choices = [{}];
    expect(await bench.account.connect()).toMatchObject({ status: "connected", problem: "service-unavailable" });
    expect(saved()).toEqual(before);
  });
});

describe("a sign-in that does not finish", () => {
  const startAndWait = async () => {
    bench.choices = ["never"];
    const done = bench.account.connect();
    await until(() => bench.account.state.status === "awaiting-browser");
    return done;
  };
  const pending = () => {
    bench.choices = ["never"];
    const done = bench.account.connect();
    return until(() => bench.account.state.status === "awaiting-browser").then(() => ({ done }));
  };
  const listenerAddress = () => new URL(bench.opened.at(-1)!).searchParams.get("redirect_uri")!;

  it("ignores a wrong state and still accepts the right answer afterwards", async () => {
    const { done } = await pending();
    const forged = await visit(`${listenerAddress()}?code=stolen&state=${"x".repeat(43)}&client_id=oaiapp_evil`);
    expect(forged.status).toBe(400);
    expect(bench.account.state.status).toBe("awaiting-browser");
    expect(service.requests).toEqual([]);
    await visit(service.approve(bench.opened[0]));
    expect((await done).status).toBe("connected");
  });

  it("does not exchange an answer without a code", async () => {
    const { done } = await pending();
    const url = new URL(service.approve(bench.opened[0]));
    url.searchParams.delete("code");
    expect((await visit(url.toString())).status).toBe(400);
    expect(service.requests).toEqual([]);
    await bench.account.cancel(bench.account.state.attempt!);
    expect((await done).problem).toBe("cancelled");
  });

  it("does not accept the answer on another path", async () => {
    const { done } = await pending();
    const good = service.approve(bench.opened[0]);
    expect((await visit(good.replace("/auth/callback", "/callback"))).status).toBe(404);
    expect(bench.account.state.status).toBe("awaiting-browser");
    await visit(good);
    expect((await done).status).toBe("connected");
  });

  it("uses a duplicate answer once", async () => {
    const { done } = await pending();
    const good = service.approve(bench.opened[0]);
    const results = await Promise.all([visit(good), visit(good), visit(good)]);
    expect(results.filter((page) => page.status === 200)).toHaveLength(1);
    expect((await done).status).toBe("connected");
    expect(service.paths()).toEqual(["/token", "/keys"]);
  });

  it("says that access was not allowed, and exchanges nothing", async () => {
    bench.choices = [{ deny: true }];
    const state = await bench.account.connect();
    expect(state).toEqual({ available: true, status: "access-denied", problem: "access-denied", planPermission: false });
    expect(service.requests).toEqual([]);
    expect(bench.vault.load().kind).toBe("empty");
    expect((await bench.pages[0]).text).toContain("Nothing was connected");
  });

  it.each([
    ["server_error", "service-unavailable"],
    ["temporarily_unavailable", "service-unavailable"],
    ["unauthorized_client", "client-rejected"],
    ["<script>alert(1)</script>", "authorization-failed"],
  ])("explains the browser answer %s", async (error, problem) => {
    bench.choices = [
      { callback: (url) => (url.searchParams.delete("code"), url.searchParams.set("error", error)) },
    ];
    const state = await bench.account.connect();
    expect(state).toMatchObject({ status: "error", problem });
    expect(JSON.stringify(state) + bench.logs.join()).not.toContain("script");
    expect((await bench.pages[0]).text).not.toContain("script");
  });

  it("keeps the registration when the code has expired, so that the next try does not register twice", async () => {
    service.answers["/token"] = [{ status: 400, body: { error: "invalid_grant" } }];
    expect(await bench.account.connect()).toMatchObject({ status: "error", problem: "code-rejected" });
    const { clientId, tokens } = saved();
    expect(tokens).toBeNull();
    await signedIn();
    expect(service.visits[1].searchParams.get("client_id")).toBe(clientId);
    expect(saved().clientId).toBe(clientId);
  });

  it("treats a first sign-in without an issued ID as incomplete", async () => {
    bench.choices = [{ callback: (url) => url.searchParams.delete("client_id") }];
    expect((await bench.account.connect()).problem).toBe("registration-incomplete");
    expect(service.requests).toEqual([]);
    expect(bench.vault.load().kind).toBe("empty");
  });

  it("can be cancelled while the browser is open, and closes the listener", async () => {
    const { done } = await pending();
    const address = listenerAddress();
    const state = await bench.account.cancel(bench.account.state.attempt!);
    expect(state).toEqual({ available: true, status: "disconnected", problem: "cancelled", planPermission: false });
    expect(await done).toEqual(state);
    expect((await visit(address)).status).toBe(0);
  });

  it("can be cancelled while the code is being exchanged, and saves nothing that arrives later", async () => {
    let release!: () => void;
    service.hold["/token"] = new Promise((resolve) => (release = resolve));
    const done = bench.account.connect();
    await until(() => service.requests.length === 1);
    await bench.account.cancel(bench.account.state.attempt!);
    release();
    expect((await done).problem).toBe("cancelled");
    expect(saved().tokens).toBeNull();
  });

  it("can be cancelled at the last moment, while it waits to be saved", async () => {
    await signedIn();
    const { done } = await pending();
    // A renewal of the saved sign-in is still running, so the new one has to wait for its turn.
    let release!: () => void;
    service.hold["/token"] = new Promise((resolve) => (release = resolve));
    const renewal = bench.account.refresh();
    await until(() => service.requests.length === 3);
    service.hold = {};
    await visit(service.approve(bench.opened[1]));
    await until(() => service.paths().filter((path) => path === "/keys").length === 2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const cancelled = bench.account.cancel(bench.account.state.attempt!);
    release();
    await Promise.all([renewal, cancelled]);
    expect((await done).problem).toBe("cancelled");
    // The first exchange and the renewal, not the cancelled exchange in between.
    const issued = service.secrets.filter((secret) => secret.startsWith("access-"));
    expect(issued).toHaveLength(3);
    expect(saved().tokens?.access).toBe(issued.at(-1));
  });

  it("is stopped only by its own Cancel", async () => {
    const { done } = await pending();
    const { attempt } = bench.account.state;
    await bench.account.cancel("00000000-0000-4000-8000-000000000000");
    expect(bench.account.state).toMatchObject({ status: "awaiting-browser", attempt });
    await bench.account.cancel(attempt!);
    await done;
  });

  it("ends by itself when the browser was closed", async () => {
    bench = createBench(service, { signInTimeout: 40 });
    const state = await startAndWait();
    expect(state).toMatchObject({ status: "disconnected", problem: "timed-out" });
    expect((await visit(listenerAddress())).status).toBe(0);
  });

  it("opens one browser page for simultaneous requests and gives everyone the same result", async () => {
    const results = await Promise.all([bench.account.connect(), bench.account.connect(), bench.account.connect()]);
    expect(bench.opened).toHaveLength(1);
    expect(new Set(results.map((state) => state.status))).toEqual(new Set(["connected"]));
    expect(service.paths()).toEqual(["/token", "/keys"]);
  });

  it("reports a browser that cannot be opened, without repeating the address", async () => {
    bench = createBench(service, { openBrowser: async (url) => Promise.reject(new Error(`cannot open ${url}`)) });
    expect(await bench.account.connect()).toMatchObject({ status: "error", problem: "browser-failed" });
    expect(bench.logs.join()).not.toContain("http");
  });

  it("can be cancelled when Windows never reports the browser as open", async () => {
    bench = createBench(service, { openBrowser: () => new Promise(() => undefined) });
    const done = bench.account.connect();
    await until(() => !!bench.account.state.attempt);
    await bench.account.cancel(bench.account.state.attempt!);
    expect((await done).problem).toBe("cancelled");
  });

  it("reports a lost connection and an unusable answer", async () => {
    service.answers["/token"] = ["drop"];
    expect((await bench.account.connect()).problem).toBe("network");
    service.answers["/token"] = [{ status: 200, body: { access_token: "only" } }];
    expect((await bench.account.connect()).problem).toBe("invalid-response");
    service.answers["/token"] = [{ status: 401, body: { error: "invalid_client" } }];
    expect((await bench.account.connect()).problem).toBe("client-rejected");
    service.answers["/keys"] = [{ status: 503 }];
    expect((await bench.account.connect()).problem).toBe("service-unavailable");
    expect(saved().tokens).toBeNull();
  });

  it.each<[string, () => void]>([
    ["is missing", () => (service.shape = ({ id_token: _dropped, ...rest }) => rest)],
    ["belongs to another sign-in", () => (service.claims = (claims) => ({ ...claims, nonce: "other" }))],
    ["is for another app", () => (service.claims = (claims) => ({ ...claims, aud: "oaiapp_other" }))],
    ["has a foreign signature", () => (service.signingKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey)],
  ])("does not trust a sign-in whose ID token %s", async (_name, change) => {
    change();
    expect(await bench.account.connect()).toMatchObject({ status: "error", problem: "identity-failed" });
    expect(saved().tokens).toBeNull();
  });

  it("stops at once when the app closes, and starts normally next time", async () => {
    const { done } = await pending();
    const address = listenerAddress();
    await bench.account.stop();
    expect((await done).problem).toBe("cancelled");
    expect((await visit(address)).status).toBe(0);
    bench.choices = [{}];
    await signedIn(bench.restart());
  });
});

describe("plan permission", () => {
  it("does not follow from signing in", async () => {
    bench.choices = [{ scopes: IDENTITY_SCOPES }];
    const state = await bench.account.connect();
    expect(state).toMatchObject({ status: "connected-without-plan", planPermission: false });
    expect(state.account?.email).toBe("person@example.com");
    expect(await problemOf(bench.account.accessToken())).toBe("no-plan-permission");
  });

  it("counts as missing when OpenAI does not list what was granted", async () => {
    service.shape = ({ scope: _dropped, ...rest }) => rest;
    expect((await bench.account.connect()).status).toBe("connected-without-plan");
  });

  it("is asked for again only when the user signs in again", async () => {
    bench.choices = [{ scopes: IDENTITY_SCOPES }, {}];
    await bench.account.connect();
    await signedIn();
    expect(service.visits.map((url) => url.searchParams.get("prompt"))).toEqual([null, "consent"]);
  });

  it("can be withdrawn by a renewal", async () => {
    await signedIn();
    service.shape = (body) => ({ ...body, scope: IDENTITY_SCOPES });
    later(HOUR);
    expect(await problemOf(bench.account.accessToken())).toBe("no-plan-permission");
    expect(bench.account.state).toMatchObject({ status: "connected-without-plan", planPermission: false });
  });

  it("is separate from what ChatGPT allows at the moment", async () => {
    await signedIn();
    bench.account.reportUsage("usage-limit");
    expect(bench.account.state).toMatchObject({ status: "usage-unavailable", problem: "usage-limit", planPermission: true });
    bench.account.reportUsage("not-eligible");
    expect(bench.account.state.problem).toBe("not-eligible");
    bench.account.reportUsage(undefined);
    expect(bench.account.state).toMatchObject({ status: "connected", problem: undefined });
  });
});

describe("renewal", () => {
  it("is not needed while the access is fresh", async () => {
    await signedIn();
    expect(await bench.account.accessToken()).toBe(saved().tokens?.access);
    expect(service.paths()).toEqual(["/token", "/keys"]);
  });

  it("happens shortly before the access runs out and replaces everything together", async () => {
    await signedIn();
    const before = saved().tokens!;
    later(HOUR - 4 * 60_000);
    const token = await bench.account.accessToken();
    const after = saved().tokens!;
    expect(token).toBe(after.access);
    expect(after.access).not.toBe(before.access);
    expect(after.refresh).not.toBe(before.refresh);
    expect(after.expiresAt).toBeGreaterThan(before.expiresAt);
    expect(service.requests.at(-1)!.form).toEqual({
      grant_type: "refresh_token",
      client_id: saved().clientId,
      refresh_token: before.refresh,
      resource: "https://api.openai.com/v1",
    });
  });

  it("shows an expired access honestly until it is renewed", async () => {
    await signedIn();
    later(HOUR + 1);
    expect(bench.account.state.status).toBe("expired");
    bench.states.length = 0;
    expect((await bench.account.refresh()).status).toBe("connected");
    expect(statuses()).toEqual(["refreshing", "connected"]);
  });

  it("runs once for many simultaneous requests", async () => {
    await signedIn();
    later(HOUR);
    const tokens = await Promise.all([
      ...Array.from({ length: 10 }, () => bench.account.accessToken()),
      bench.account.refresh().then(() => saved().tokens!.access),
    ]);
    expect(new Set(tokens).size).toBe(1);
    expect(service.requests.filter(({ form }) => form.grant_type === "refresh_token")).toHaveLength(1);
    expect(bench.account.state.status).toBe("connected");
  });

  it.each([
    "invalid_grant",
    "invalid_refresh_token",
    "token_expired",
    "refresh_token_expired",
    "refresh_token_invalidated",
    "refresh_token_reused",
  ])("ends the sign-in after %s, keeps the registration and does not try again", async (code) => {
    await signedIn();
    const { clientId } = saved();
    later(HOUR);
    service.answers["/token"] = [{ status: 400, body: { error: { code, message: "detail that must stay private" } } }];
    expect(await problemOf(bench.account.accessToken())).toBe("session-ended");
    expect(bench.account.state).toMatchObject({
      status: "reconnection-required",
      problem: "session-ended",
      account: { email: "person@example.com" },
      planPermission: false,
    });
    expect(saved()).toMatchObject({ clientId, tokens: null, ended: true });
    const count = service.requests.length;
    expect(await problemOf(bench.account.accessToken())).toBe("session-ended");
    await bench.account.refresh();
    expect(service.requests).toHaveLength(count);
    expect(bench.restart().account.state.status).toBe("reconnection-required");
    await signedIn();
    expect(service.visits.at(-1)!.searchParams.get("client_id")).toBe(clientId);
  });

  it("notices when the user disconnected the app in ChatGPT", async () => {
    await signedIn();
    service.disconnectEverywhere();
    later(HOUR);
    expect((await bench.account.refresh()).status).toBe("reconnection-required");
  });

  it.each<[string, { status: number; body?: unknown } | "drop", ChatGptProblem]>([
    ["no connection", "drop", "network"],
    ["a server error", { status: 503 }, "service-unavailable"],
    ["too many requests", { status: 429 }, "service-unavailable"],
    ["an unusable answer", { status: 200, body: {} }, "invalid-response"],
  ])("keeps the sign-in after %s", async (_name, answer, problem) => {
    await signedIn();
    const before = saved();
    later(HOUR + 1);
    service.answers["/token"] = [answer];
    expect(await problemOf(bench.account.accessToken())).toBe(problem);
    expect(bench.account.state).toMatchObject({ status: "expired", problem });
    expect(saved()).toEqual(before);
    expect((await bench.account.refresh()).status).toBe("connected");
  });

  it("uses the current access when OpenAI is briefly out of reach", async () => {
    await signedIn();
    later(HOUR - 60_000);
    service.answers["/token"] = ["drop"];
    expect(await bench.account.accessToken()).toBe(saved().tokens?.access);
  });

  it("reports a refused registration without deleting it", async () => {
    await signedIn();
    later(HOUR);
    service.answers["/token"] = [{ status: 401, body: { error: "invalid_client" } }];
    expect(await bench.account.refresh()).toMatchObject({ status: "error", problem: "client-rejected" });
    expect(saved().tokens).not.toBeNull();
  });

  it("does not trust a token when the clock was set back", async () => {
    await signedIn();
    later(-24 * HOUR);
    expect(bench.account.state.status).toBe("expired");
  });

  it("without a refresh token ends when the access does", async () => {
    service.shape = ({ refresh_token: _dropped, ...rest }) => rest;
    await signedIn();
    later(HOUR);
    expect(await problemOf(bench.account.accessToken())).toBe("session-ended");
    expect(service.paths()).toEqual(["/token", "/keys"]);
  });

  it("finishes and saves its replacement before the app closes", async () => {
    await signedIn();
    later(HOUR);
    let release!: () => void;
    service.hold["/token"] = new Promise((resolve) => (release = resolve));
    const renewal = bench.account.refresh();
    await until(() => service.requests.length === 3);
    const stopped = bench.account.stop();
    setTimeout(release, 20);
    await stopped;
    expect(bench.restart().account.state.status).toBe("connected");
    await renewal;
    // A service that never answers does not keep the app open.
    service.hold["/token"] = new Promise(() => undefined);
    void bench.account.refresh();
    const started = performance.now();
    await bench.account.stop(50);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});

describe("sign-out", () => {
  it("ends the session at OpenAI, deletes the tokens and keeps the registration", async () => {
    await signedIn();
    const { clientId, tokens } = saved();
    const state = await bench.account.disconnect();
    expect(state).toEqual({ available: true, status: "disconnected", planPermission: false, remembered: true });
    expect(service.requests.at(-1)).toEqual({
      path: "/revoke",
      form: { token: tokens!.refresh, token_type_hint: "refresh_token", client_id: clientId },
    });
    expect(saved()).toMatchObject({ clientId, tokens: null, ended: false });
    expect(await problemOf(bench.account.accessToken())).toBe("not-signed-in");
    await signedIn();
    expect(service.visits[1].searchParams.get("client_id")).toBe(clientId);
  });

  it("can forget the account, so that another one can be used; the host ID stays", async () => {
    await signedIn();
    const host = bench.vault.hostId();
    await bench.account.forget();
    expect(bench.vault.load().kind).toBe("empty");
    expect(service.revoked).toHaveLength(1);
    bench.choices = [{ subject: "user-2", email: "other@example.com" }];
    expect((await signedIn()).account?.email).toBe("other@example.com");
    expect(service.visits[1].searchParams.get("client_id")).toBe(NEW_CLIENT);
    expect(service.visits[1].searchParams.get("ext_agent_host_id")).toBe(host);
  });

  it("tries again after a short failure", async () => {
    await signedIn();
    service.answers["/revoke"] = ["drop", { status: 503 }];
    expect((await bench.account.disconnect()).problem).toBeUndefined();
    expect(service.revoked).toHaveLength(1);
  });

  it("deletes the tokens anyway when OpenAI cannot be reached, and says that it was not confirmed", async () => {
    await signedIn();
    service.answers["/revoke"] = ["drop", "drop", "drop"];
    const state = await bench.account.disconnect();
    expect(state).toMatchObject({ status: "disconnected", problem: "revocation-unconfirmed" });
    expect(saved().tokens).toBeNull();
    expect(service.paths().filter((path) => path === "/revoke")).toHaveLength(3);
  });

  it("does not repeat a refused request", async () => {
    await signedIn();
    service.answers["/revoke"] = [{ status: 400 }];
    expect((await bench.account.disconnect()).problem).toBe("revocation-unconfirmed");
    expect(service.paths().filter((path) => path === "/revoke")).toHaveLength(1);
  });

  it("waits for a running renewal and ends the newest session", async () => {
    await signedIn();
    later(HOUR);
    let release!: () => void;
    service.hold["/token"] = new Promise((resolve) => (release = resolve));
    const renewal = bench.account.refresh();
    await until(() => service.requests.length === 3);
    const signOut = bench.account.disconnect();
    release();
    await Promise.all([renewal, signOut]);
    const newest = service.secrets.filter((secret) => secret.startsWith("refresh-")).at(-1);
    expect(service.revoked).toEqual([newest]);
    expect(saved().tokens).toBeNull();
    expect(bench.account.state.status).toBe("disconnected");
  });

  it("stops an open sign-in first", async () => {
    bench.choices = ["never"];
    const done = bench.account.connect();
    await until(() => bench.account.state.status === "awaiting-browser");
    expect((await bench.account.disconnect()).status).toBe("disconnected");
    await done;
    expect(bench.vault.load().kind).toBe("empty");
  });

  it("does nothing on the network when nobody is signed in", async () => {
    expect((await bench.account.disconnect()).status).toBe("disconnected");
    expect((await bench.account.refresh()).problem).toBe("not-signed-in");
    expect(service.requests).toEqual([]);
  });
});

describe("encrypted storage", () => {
  it("contains no readable value", async () => {
    await signedIn();
    const { clientId, tokens } = saved();
    const values = [clientId, tokens!.access, tokens!.refresh!, bench.vault.hostId(), "person@example.com", "Sample", "user-1"];
    for (const value of values) {
      expect(bench.file.text).not.toContain(value);
      expect(bench.file.text).not.toContain(Buffer.from(value).toString("base64").replace(/=+$/, ""));
    }
    expect(Object.keys(JSON.parse(bench.file.text!)).sort()).toEqual(["account", "host", "version"]);
  });

  it("never holds the ID token: it is checked once and dropped", async () => {
    await signedIn();
    const idToken = service.secrets.find((secret) => secret.startsWith("eyJ"))!;
    expect(JSON.stringify(saved())).not.toContain(idToken);
  });

  it("survives a restart without a request", async () => {
    await signedIn();
    const count = service.requests.length;
    const next = bench.restart();
    expect(next.account.state).toMatchObject({ status: "connected", account: { email: "person@example.com" } });
    expect(await next.account.accessToken()).toBe(saved().tokens?.access);
    expect(service.requests).toHaveLength(count);
    later(HOUR);
    expect(bench.restart().account.state.status).toBe("expired");
  });

  it("without Windows encryption: no browser, no request, nothing written, nothing deleted", async () => {
    bench.crypto.available = false;
    expect(await bench.account.connect()).toMatchObject({ status: "error", problem: "encryption-unavailable" });
    expect(bench.opened).toEqual([]);
    expect(bench.file.text).toBeNull();
    bench.crypto.available = true;
    await signedIn();
    const before = bench.file.text;
    bench.crypto.available = false;
    expect(bench.account.state).toMatchObject({ status: "error", problem: "encryption-unavailable" });
    expect(await problemOf(bench.account.accessToken())).toBe("encryption-unavailable");
    expect(bench.file.text).toBe(before);
    bench.crypto.available = true;
    expect(bench.account.state.status).toBe("connected");
  });

  it.each<[string, (b: Bench) => void]>([
    ["encryption fails", (b) => (b.crypto.broken = true)],
    ["the disk is full", (b) => (b.file.full = true)],
  ])("does not pretend to be connected when %s", async (_name, breakIt) => {
    const { hold } = service;
    let release!: () => void;
    hold["/keys"] = new Promise((resolve) => (release = resolve));
    const done = bench.account.connect();
    await until(() => service.paths().includes("/keys"));
    breakIt(bench);
    release();
    const state = await done;
    expect(state).toMatchObject({ status: "error", problem: "storage-failed" });
    expect(JSON.stringify(state) + bench.logs.join()).not.toMatch(/access-|refresh-/);
    expect(saved().tokens).toBeNull();
  });

  it("does not use a renewal that could not be saved", async () => {
    await signedIn();
    later(HOUR);
    bench.file.full = true;
    expect(await problemOf(bench.account.accessToken())).toBe("storage-failed");
    expect(bench.account.state).toMatchObject({ status: "error", problem: "storage-failed" });
  });

  it.each<[string, (b: Bench) => void]>([
    ["damaged ciphertext", (b) => (b.file.text = b.file.text!.replace(/"account":"[^"]{8}/, '"account":"AAAAAAAA'))],
    ["a record that is not ours", (b) => (b.file.text = '{"version":1,"host":7}')],
    ["another Windows account", (b) => (b.crypto.decryptString = () => { throw new Error("DPAPI"); })],
  ])("asks for a new sign-in after %s", async (_name, damage) => {
    await signedIn();
    damage(bench);
    expect(bench.account.state).toEqual({
      available: true,
      status: "reconnection-required",
      problem: "credentials-unreadable",
      planPermission: false,
    });
    expect(await problemOf(bench.account.accessToken())).toBe("credentials-unreadable");
    const count = service.requests.length;
    expect((await bench.account.forget()).problem).toBe("revocation-unconfirmed");
    expect(service.requests).toHaveLength(count);
  });

  it("deletes nothing while another program holds the file", async () => {
    await signedIn();
    bench.file.busy = true;
    expect(bench.account.state.problem).toBe("credentials-unreadable");
    expect(await problemOf(bench.account.accessToken())).toBe("credentials-unreadable");
    bench.file.busy = false;
    expect(bench.account.state.status).toBe("connected");
  });

  it.each([
    ["is not JSON", "{broken", "disconnected"],
    ["has a damaged record", '{"version":1,"host":7}', "reconnection-required"],
  ])("recovers with a new registration when the file %s", async (_name, text, status) => {
    await signedIn();
    bench.file.text = text;
    expect(bench.account.state.status).toBe(status);
    await signedIn();
    expect(service.visits.map((url) => url.searchParams.get("client_id"))).toEqual([NEW_CLIENT, NEW_CLIENT]);
    const hosts = service.visits.map((url) => url.searchParams.get("ext_agent_host_id"));
    expect(hosts[0]).not.toBe(hosts[1]);
  });

  it("never saves the placeholder as the registration", () => {
    expect(() => bench.vault.save({ clientId: NEW_CLIENT, ended: false, tokens: null })).toThrow();
  });
});

describe("nothing leaks", () => {
  it("keeps every secret out of states, logs and errors, in success and failure", async () => {
    const errors: string[] = [];
    const states: ChatGptState[] = [];
    const note = (error: Error) => errors.push(`${error.message} ${error.stack} ${JSON.stringify(error)}`);
    await signedIn();
    later(HOUR);
    await bench.account.accessToken();
    later(HOUR);
    service.answers["/token"] = [{ status: 400, body: { error_description: service.secrets.join() } }];
    await bench.account.accessToken().catch(note);
    service.answers["/token"] = [{ status: 400, body: { error: "invalid_grant", error_description: service.secrets.join() } }];
    await bench.account.accessToken().catch(note);
    states.push(await bench.account.connect(), await bench.account.disconnect(), await bench.account.forget());
    const everything = JSON.stringify([states, bench.states]) + bench.logs.join() + errors.join();
    expect(errors).toHaveLength(2);
    expect(service.secrets.length).toBeGreaterThan(10);
    for (const secret of service.secrets) expect(everything).not.toContain(secret);
    for (const url of service.visits)
      for (const name of ["ext_agent_host_id", "code_challenge", "redirect_uri"])
        expect(everything).not.toContain(url.searchParams.get(name));
    expect(everything).not.toContain("oaiapp_");
    expect(bench.logs.join()).not.toContain("person@example.com");
  });

  it("sends only to the sign-in service, without cookies, redirects or cache", async () => {
    const calls: Array<[string, RequestInit]> = [];
    bench = createBench(service, { fetchFn: (url, init) => (calls.push([url, init]), fetch(url, init)) });
    await signedIn();
    await bench.account.refresh();
    await bench.account.disconnect();
    const { token, keys, revoke } = service.endpoints;
    expect(calls.map(([url]) => url)).toEqual([token, keys, token, revoke]);
    for (const [url, init] of calls) {
      expect(init).toMatchObject({ redirect: "error", credentials: "omit", cache: "no-store" });
      expect(url).not.toMatch(/[?#]/);
    }
  });
});
