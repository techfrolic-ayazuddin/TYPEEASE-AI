/**
 * TypeEase AI - The ChatGPT account of this installation: sign in, renew, sign out (main process only).
 *
 * Rules that hold in every path:
 * - One sign-in at a time, one renewal at a time. Whoever asks second gets the result of the first.
 * - A new sign-in stays separate from the saved one until the ID token is verified and belongs to the same account.
 * - Everything that reads and then replaces tokens runs in `exclusive`, so results cannot overtake each other.
 * - A failure never reaches for another provider. It ends here, with a problem the user can understand.
 * - Nothing starts by itself: no request and no browser without a call from the user.
 */
import { createHash, randomUUID } from "node:crypto";
import type { ChatGptProblem, ChatGptState, ChatGptStatus, ChatGptUsageProblem } from "../../shared/chatgpt";
import { listenForCallback } from "./callback-listener";
import type { CredentialVault, StoredAccount, StoredTokens } from "./credential-vault";
import { verifyIdToken, type VerifiedIdentity } from "./id-token";
import { allowsPlan, type OAuthClient, type TokenResponse } from "./oauth-client";
import { authorizationUrl, ChatGptError, createAttemptSecrets } from "./protocol";

export interface AccountOptions {
  vault: CredentialVault;
  oauth: OAuthClient;
  /** Opens the system browser. The address holds one-time values and must not be logged. */
  openBrowser: (url: string) => Promise<void>;
  /** Event names and problem codes only. */
  log: (event: string, problem?: ChatGptProblem) => void;
  /** How long the browser may take. */
  signInTimeout?: number;
  /** Waits between attempts to end a session at OpenAI. */
  revokeDelays?: readonly number[];
}

interface Attempt {
  id: string;
  phase: "connecting" | "awaiting-browser";
  control: AbortController;
  done: Promise<void>;
}

/** Renew this long before the access runs out, so that a request does not lose it halfway. */
const RENEW_EARLY = 5 * 60_000;
const SIGN_IN_TIMEOUT = 5 * 60_000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const problemOf = (error: unknown): ChatGptProblem =>
  error instanceof ChatGptError ? error.problem : "invalid-response";

const usable = (tokens: StoredTokens, margin = 0): boolean =>
  // A clock that was set back would make an old token look fresh.
  Date.now() >= tokens.savedAt - 60_000 && Date.now() + margin < tokens.expiresAt;

const toStored = (response: TokenResponse, previous?: StoredTokens): StoredTokens => ({
  access: response.accessToken,
  refresh: response.refreshToken ?? previous?.refresh,
  savedAt: Date.now(),
  expiresAt: Date.now() + response.lifetime,
  // OAuth leaves the scope out of a renewal when it did not change. At sign-in, silence means no permission.
  scopes: response.scopes ?? previous?.scopes ?? [],
});

export class ChatGptAccount {
  private readonly listeners = new Set<(state: ChatGptState) => void>();
  private attempt: Attempt | null = null;
  private renewal: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private problem: ChatGptProblem | undefined;
  private boundary = new Set<() => void>();
  private epoch = 0;
  private ending = 0;

  onBoundary(listener: () => void): void {
    this.boundary.add(listener);
  }

  private invalidate(): void {
    this.epoch++;
    for (const listener of this.boundary) listener();
  }

  private usage: ChatGptUsageProblem | undefined;

  constructor(private readonly options: AccountOptions) {}

  onState(listener: (state: ChatGptState) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  // Never crosses IPC. Model selections belong to one verified registration and subject.
  get planReference() {
    const saved = this.options.vault.load();
    if (saved.kind !== "account" || !saved.account.subject) return undefined;
    return createHash("sha256")
      .update(JSON.stringify([saved.account.clientId, saved.account.subject]))
      .digest("hex");
  }

  /** Safe to show: no token, code, client ID or host ID. */
  get state(): ChatGptState {
    const content = this.options.vault.load();
    const saved = content.kind === "account" ? content.account : undefined;
    const { status, problem } = this.assess(content.kind, saved);
    const account = saved?.tokens || saved?.ended ? saved : undefined;
    return {
      available: true,
      status,
      ...(saved?.subject && !account ? { remembered: true } : {}),
      attempt: this.attempt?.id,
      account: account && { email: account.email, name: account.name },
      planPermission: allowsPlan(saved?.tokens?.scopes),
      problem,
    };
  }

  /** Sign in, or sign in again. A second call while one is open joins it and opens no second browser page. */
  async connect(): Promise<ChatGptState> {
    if (this.ending) return this.state;
    if (!this.attempt) {
      this.invalidate();
      const attempt: Attempt = {
        id: randomUUID(),
        phase: "connecting",
        control: new AbortController(),
        done: Promise.resolve(),
      };
      this.attempt = attempt;
      this.problem = undefined;
      attempt.done = this.signIn(attempt).then(
        () => this.finish("signed-in"),
        (error: unknown) => this.finish("sign-in-stopped", problemOf(error)),
      );
      this.announce();
    }
    await this.attempt.done;
    return this.state;
  }

  /** Stops only the sign-in the caller was looking at. */
  async cancel(attemptId: string): Promise<ChatGptState> {
    if (this.attempt?.id === attemptId) await this.abortAttempt();
    return this.state;
  }

  /** Renew the access now. */
  async refresh(): Promise<ChatGptState> {
    try {
      await this.renew();
    } catch {
      // The state already says what happened.
    }
    return this.state;
  }

  /**
   * The access token for one request to OpenAI, renewed when needed. For the main process only (Stage 15K.1C.2).
   * Throws instead of falling back to anything else.
   */
  async accessToken(): Promise<string> {
    const epoch = this.epoch;
    if (this.ending || this.attempt) throw new ChatGptError("not-signed-in");
    let tokens = this.savedTokens();
    if (!allowsPlan(tokens.scopes)) throw new ChatGptError("no-plan-permission");
    if (!usable(tokens, RENEW_EARLY)) {
      try {
        await this.renew();
      } catch (error) {
        // OpenAI was out of reach for a moment and the current token still works.
        if (!["network", "service-unavailable"].includes(problemOf(error)) || !usable(tokens)) throw error;
      }
      tokens = this.savedTokens();
      if (!allowsPlan(tokens.scopes)) throw new ChatGptError("no-plan-permission");
    }
    if (this.epoch !== epoch) throw new ChatGptError("session-ended");
    return tokens.access;
  }

  /** What a writing request learned about plan usage. `undefined` after a request that worked. */
  reportUsage(problem: ChatGptUsageProblem | undefined): void {
    if (this.usage === problem) return;
    this.usage = problem;
    this.announce();
  }

  /** Sign out: end the session at OpenAI, then delete the tokens. The registration stays for the next sign-in. */
  disconnect(): Promise<ChatGptState> {
    return this.signOut(false);
  }

  /** Sign out and delete everything about the account. The host ID stays: it belongs to the installation. */
  forget(): Promise<ChatGptState> {
    return this.signOut(true);
  }

  /** The app is closing: drop an open sign-in, but let a renewal store its replacement token first. */
  async stop(limit = 3_000): Promise<void> {
    this.ending++;
    this.invalidate();
    try {
      await Promise.race([Promise.all([this.abortAttempt(), this.queue]), wait(limit)]);
    } finally {
      this.ending--;
    }
  }

  // ---- Sign-in ------------------------------------------------------------

  private async signIn(attempt: Attempt): Promise<void> {
    const { vault, oauth, openBrowser } = this.options;
    const { signal } = attempt.control;
    const timer = setTimeout(
      () => attempt.control.abort(new ChatGptError("timed-out")),
      this.options.signInTimeout ?? SIGN_IN_TIMEOUT,
    );
    try {
      // Waits for a sign-out or renewal that is still running, then reads what it left behind.
      const { hostId, known } = await this.exclusive(() => {
        // Refuses without Windows encryption, so a sign-in that cannot be saved never opens the browser.
        const hostId = vault.hostId();
        const content = vault.load();
        if (content.kind === "unreadable") vault.clear();
        return { hostId, known: content.kind === "account" ? content.account : undefined };
      });
      const secrets = createAttemptSecrets();
      const listener = await listenForCallback(secrets.state, oauth.endpoints.issuer, signal);
      try {
        const url = authorizationUrl(
          {
            ...secrets,
            hostId,
            redirectUri: listener.redirectUri,
            clientId: known?.clientId,
            email: known?.email,
            askConsent: !!known?.tokens && !allowsPlan(known.tokens.scopes),
          },
          oauth.endpoints.authorize,
        );
        const opened = openBrowser(url).catch(() => {
          throw new ChatGptError("browser-failed");
        });
        // Whatever comes first: a browser that Windows never reports as open must not block Cancel.
        await Promise.race([opened, listener.result]);
        attempt.phase = "awaiting-browser";
        this.announce();

        const callback = await listener.result;
        attempt.phase = "connecting";
        this.announce();
        if ("error" in callback) throw new ChatGptError(authorizationProblem(callback.error));
        if (known && callback.clientId && callback.clientId !== known.clientId) {
          throw new ChatGptError("account-mismatch");
        }
        const clientId = known?.clientId ?? callback.clientId;
        if (!clientId) throw new ChatGptError("registration-incomplete");
        // Kept before the exchange, so that a failed exchange does not register the app a second time.
        if (!known) await this.exclusive(() => vault.save({ clientId, ended: false, tokens: null }));

        const response = await oauth.exchangeCode(
          { clientId, code: callback.code, verifier: secrets.verifier, redirectUri: listener.redirectUri },
          signal,
        );
        if (!response.idToken) throw new ChatGptError("identity-failed");
        const keys = await oauth.signingKeys(signal);
        const identity = verifyIdToken(response.idToken, keys, {
          issuer: oauth.endpoints.issuer,
          clientId,
          nonce: secrets.nonce,
          now: Date.now(),
        });
        await this.exclusive(() => {
          signal.throwIfAborted();
          this.adopt(clientId, identity, response);
        });
      } finally {
        listener.close();
      }
    } finally {
      clearTimeout(timer);
    }
  }

  /** The new sign-in replaces the saved one only if both belong to the same verified account. */
  private adopt(clientId: string, identity: VerifiedIdentity, response: TokenResponse): void {
    const content = this.options.vault.load();
    const saved = content.kind === "account" ? content.account : undefined;
    if (saved?.clientId === clientId && saved.subject && saved.subject !== identity.subject) {
      throw new ChatGptError("account-mismatch");
    }
    this.options.vault.save({ clientId, ...identity, ended: false, tokens: toStored(response) });
    this.usage = undefined;
  }

  private async abortAttempt(): Promise<void> {
    const attempt = this.attempt;
    attempt?.control.abort(new ChatGptError("cancelled"));
    await attempt?.done;
  }

  private finish(event: string, problem?: ChatGptProblem): void {
    this.attempt = null;
    this.problem = problem;
    this.options.log(event, problem);
    this.announce();
  }

  // ---- Renewal ------------------------------------------------------------

  /** One renewal for everyone who asks. A refresh token works once, so two requests would end the session. */
  private renew(): Promise<void> {
    if (!this.renewal) {
      this.renewal = this.exclusive(() => this.renewNow()).then(
        () => this.renewed("renewed"),
        (error: unknown) => {
          this.renewed("renewal-failed", problemOf(error));
          throw error;
        },
      );
      this.announce();
    }
    return this.renewal;
  }

  private renewed(event: string, problem?: ChatGptProblem): void {
    this.renewal = null;
    this.problem = problem;
    if (!this.state.planPermission) this.invalidate();
    this.options.log(event, problem);
    this.announce();
  }

  private async renewNow(): Promise<void> {
    const { vault, oauth } = this.options;
    const account = this.savedAccount();
    const { clientId, tokens } = account;
    if (!tokens) throw new ChatGptError(account.ended ? "session-ended" : "not-signed-in");
    try {
      if (!tokens.refresh) throw new ChatGptError("session-ended");
      const response = await oauth.refresh(clientId, tokens.refresh);
      // Saved before anyone uses it: the old refresh token is already worthless.
      vault.save({ ...account, ended: false, tokens: toStored(response, tokens) });
    } catch (error) {
      if (problemOf(error) === "session-ended") vault.save({ ...account, ended: true, tokens: null });
      throw error;
    }
  }

  // ---- Sign-out -----------------------------------------------------------

  private async signOut(everything: boolean): Promise<ChatGptState> {
    this.ending++;
    this.invalidate();
    await this.abortAttempt();
    try {
      const confirmed = await this.exclusive(async () => {
        const { vault } = this.options;
        const content = vault.load();
        const account = content.kind === "account" ? content.account : undefined;
        const ended = await this.endSession(account);
        if (account && !everything) vault.save({ ...account, ended: false, tokens: null });
        else vault.clear();
        // Tokens that cannot be read cannot be ended at OpenAI either.
        return ended && content.kind !== "unreadable" && content.kind !== "locked";
      });
      this.problem = confirmed ? undefined : "revocation-unconfirmed";
    } catch (error) {
      this.problem = problemOf(error);
    }
    this.usage = undefined;
    this.ending--;
    this.options.log(everything ? "account-removed" : "signed-out", this.problem);
    this.announce();
    return this.state;
  }

  private async endSession(account: StoredAccount | undefined): Promise<boolean> {
    if (!account?.tokens) return true;
    // Without a refresh token there is nothing to revoke; the access token runs out within the hour.
    if (!account.tokens.refresh) return !usable(account.tokens);
    for (const delay of [...(this.options.revokeDelays ?? [500, 1_500]), undefined]) {
      try {
        return await this.options.oauth.revoke(account.clientId, account.tokens.refresh);
      } catch {
        if (delay !== undefined) await wait(delay);
      }
    }
    return false;
  }

  // ---- State --------------------------------------------------------------

  private assess(
    kind: ReturnType<CredentialVault["load"]>["kind"],
    saved: StoredAccount | undefined,
  ): { status: ChatGptStatus; problem?: ChatGptProblem } {
    if (this.attempt) return { status: this.attempt.phase };
    if (this.renewal) return { status: "refreshing" };
    const problem = this.problem;
    if (kind === "locked") return { status: "error", problem: "encryption-unavailable" };
    if (kind === "unreadable") return { status: "reconnection-required", problem: "credentials-unreadable" };
    if (saved?.tokens) {
      if (problem === "client-rejected" || problem === "storage-failed") return { status: "error", problem };
      if (!allowsPlan(saved.tokens.scopes)) return { status: "connected-without-plan", problem };
      if (!usable(saved.tokens)) return { status: "expired", problem };
      if (this.usage) return { status: "usage-unavailable", problem: this.usage };
      return { status: "connected", problem };
    }
    if (saved?.ended) return { status: "reconnection-required", problem: problem ?? "session-ended" };
    if (problem === "access-denied") return { status: "access-denied", problem };
    const calm = [undefined, "cancelled", "timed-out", "revocation-unconfirmed", "not-signed-in"];
    return { status: calm.includes(problem) ? "disconnected" : "error", problem };
  }

  private savedAccount(): StoredAccount {
    const content = this.options.vault.load();
    if (content.kind === "account") return content.account;
    if (content.kind === "locked") throw new ChatGptError("encryption-unavailable");
    throw new ChatGptError(content.kind === "unreadable" ? "credentials-unreadable" : "not-signed-in");
  }

  private savedTokens(): StoredTokens {
    const { tokens, ended } = this.savedAccount();
    if (!tokens) throw new ChatGptError(ended ? "session-ended" : "not-signed-in");
    return tokens;
  }

  private announce(): void {
    const state = this.state;
    for (const listener of this.listeners) listener(state);
  }

  private exclusive<T>(work: () => T | Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

/** OAuth error codes from the callback (RFC 6749, 4.1.2.1). The text itself is never kept or shown. */
function authorizationProblem(error: string): ChatGptProblem {
  if (error === "access_denied") return "access-denied";
  if (error === "server_error" || error === "temporarily_unavailable") return "service-unavailable";
  if (error === "unauthorized_client" || error === "invalid_client") return "client-rejected";
  return "authorization-failed";
}
