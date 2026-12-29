import { z } from "zod";
import { AIError } from "../ai/errors";
import { buildMessages, buildAlternativesPrompt, parseAlternatives, extractPlainText } from "../ai/prompts";
import {
  GenerationCancelledError,
  type AIProvider,
  type GenerateEvent,
  type GenerateRequest,
} from "../ai/types";
import { termPattern } from "../voice/smart-format";
import type { ChatGptAccount } from "./account";
import { ChatGptError } from "./protocol";
import { answer, failure, providerError } from "./responses";

const Catalog = z.object({ models: z.array(z.unknown()).max(5000) });
const Visible = z.object({
  visibility: z.literal("list"),
  slug: z.string().regex(/^[a-zA-Z0-9._:/-]{1,160}$/),
  display_name: z.string().trim().min(1).max(200),
});
type Session = Pick<ChatGptAccount, "accessToken" | "reportUsage" | "onBoundary">;
export type Transport = (url: string, init: RequestInit) => Promise<Response>;

// A renewal is shared with other callers and cannot be aborted just because this request ended.
// Detach the caller immediately, even if an Electron transport delays its abort notification.
function untilAbort<T>(job: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    job.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

function prompt(request: GenerateRequest, count?: number) {
  const style = request.writingStyle;
  const safe = style
    ? {
        ...request,
        writingStyle: {
          ...style,
          dictionary: style.enabled
            ? style.dictionary.filter((t) => termPattern([t]).test(request.text))
            : [],
        },
      }
    : request;
  if (count) return buildAlternativesPrompt(safe, count);
  const { messages } = buildMessages(safe);
  return { system: messages[0].content, user: messages[1].content };
}

// Only the trusted composition root supplies transport. No renderer URL, headers, account or key.
export class ChatGptWriting implements AIProvider {
  readonly id = "chatgpt";
  readonly singlePass = true;
  readonly supportsVariations = true;
  private models: { slug: string; name: string }[] = [];
  private selected = "";
  private missingModel = false;
  private welcome = false;
  private blocked?: AIError;
  private retryAt = 0;
  private generation = new AbortController();
  private loading?: Promise<void>;
  private current?: AbortSignal;
  private version = 0;
  private revision = 0;
  get routeIdentity() {
    return "plan-" + this.revision;
  }
  private routes = { writing: false, formatting: false };
  constructor(
    private account: Session,
    private transport: Transport,
    private changed: (clear: boolean) => void = () => {},
    private timeout = 30000,
    private prefs?: import("../ai/plan-preferences").PlanPreferences,
    private reference?: () => string | undefined,
  ) {
    if (prefs) this.routes = { writing: prefs.value.writing, formatting: prefs.value.formatting };
    account.onBoundary(() => {
      this.models = [];
      this.selected = "";
      this.welcome = false;
      this.missingModel = false;
      this.blocked = undefined;
      this.retryAt = 0;
      this.invalidate(true);
    });
  }
  syncAccount(state: import("../../shared/chatgpt").ChatGptState) {
    if (!this.prefs || state.attempt || state.status === "refreshing") return;
    const ref = this.reference?.();
    const saved = this.prefs.value.selection;
    if (saved && ((ref && saved.account !== ref) || (!ref && state.status === "disconnected"))) {
      try {
        this.prefs.save({ selection: undefined });
      } catch {
        /* A missing identity cannot restore a selection. */
      }
    }
    if (!state.planPermission || !ref || (saved && saved.account !== ref)) {
      if (this.selected || this.models.length || this.welcome) {
        this.models = [];
        this.selected = "";
        this.welcome = false;
        this.invalidate(true);
      }
      return;
    }
    const welcome = !this.prefs.value.acknowledged;
    const notify = this.welcome !== welcome;
    this.welcome = welcome;
    if (!this.selected && !this.missingModel && saved?.account === ref && !this.models.length) {
      this.selected = saved.slug;
      this.models = [{ slug: saved.slug, name: saved.slug }];
      this.version++;
    } else if (!notify) return;
    this.changed(false);
  }
  acknowledge() {
    this.prefs?.save({ acknowledged: true });
    this.welcome = false;
    this.changed(false);
  }
  private loseModel() {
    this.selected = "";
    this.missingModel = true;
    try {
      this.prefs?.save({ selection: undefined });
    } catch {
      /* Server still enforces model availability. */
    }
  }
  get state() {
    return {
      ...this.routes,
      ...(this.prefs && { welcome: this.welcome, missingModel: this.missingModel }),
      version: this.version,
      models: this.models,
      model: this.selected,
      problem: this.blocked?.kind,
    };
  }
  get model() {
    return this.selected;
  }
  get writing() {
    return this.routes.writing;
  }
  get formatting() {
    return this.routes.formatting;
  }
  get route() {
    return { providerId: this.id, providerName: "ChatGPT", modelId: this.selected };
  }
  private invalidate(clear = false) {
    this.version++;
    this.revision++;
    this.generation.abort();
    this.generation = new AbortController();
    this.loading = undefined;
    this.current = undefined;
    this.changed(clear);
  }
  configure(model: string, writing: boolean, formatting: boolean, version: number) {
    if (
      version !== this.version ||
      ((model || (writing && !this.writing) || (formatting && !this.formatting)) &&
        !this.models.some((m) => m.slug === model))
    )
      throw failure("plan-model");
    const switched = this.writing !== writing || this.selected !== model;
    if (!switched && formatting === this.formatting) return;
    const account = this.reference?.();
    if (this.prefs && model && !account) throw failure("plan-login");
    this.prefs?.save({
      writing,
      formatting,
      selection: model && account ? { account, slug: model } : undefined,
      acknowledged: this.prefs.value.acknowledged || (writing && this.welcome),
    });
    if (writing) this.welcome = false;
    if (model) this.missingModel = false;
    this.selected = model;
    this.routes = { writing, formatting };
    this.invalidate(switched);
  }
  resume() {
    if (this.blocked?.kind !== "plan-limit") return;
    this.blocked = undefined;
    this.account.reportUsage(undefined);
    this.changed(false);
  }
  private check() {
    if (this.blocked) throw this.blocked;
    if (Date.now() < this.retryAt) throw failure("plan-busy");
  }
  private issue(error: unknown, signal: AbortSignal): never {
    if (signal.aborted) {
      if (signal.reason?.name === "TimeoutError") throw failure("timeout");
      throw new GenerationCancelledError();
    }
    const problem =
      error instanceof AIError
        ? error
        : error instanceof ChatGptError
          ? failure(
              error.problem === "no-plan-permission"
                ? "plan-permission"
                : ["network", "service-unavailable"].includes(error.problem)
                  ? "plan-busy"
                  : "plan-login",
            )
          : failure("plan-interrupted");
    switch (problem.kind) {
      case "plan-login":
      case "plan-permission":
      case "plan-limit":
      case "plan-account":
        this.blocked = problem;
        if (problem.kind === "plan-limit" || problem.kind === "plan-account")
          this.account.reportUsage(problem.kind === "plan-limit" ? "usage-limit" : "not-eligible");
        this.changed(false);
        break;
      case "plan-busy":
        this.retryAt = Date.now() + 5000;
        this.account.reportUsage("usage-check-failed");
        break;
      case "plan-model":
        if (this.selected) {
          this.loseModel();
          this.models = [];
          this.version++;
          this.revision++;
          this.changed(false);
        }
        break;
    }
    throw problem;
  }
  private async send(signal: AbortSignal, body?: string) {
    this.check();
    signal.throwIfAborted();
    const token = await untilAbort(this.account.accessToken(), signal);
    signal.throwIfAborted();
    this.check();
    const response = await untilAbort(
      this.transport(body ? "https://api.openai.com/v1/responses" : "https://api.openai.com/v1/models", {
        signal,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + token,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body,
      }),
      signal,
    );
    signal.throwIfAborted();
    if (!response.ok)
      throw providerError(
        response.status,
        await untilAbort(
          response.json().catch(() => null),
          signal,
        ),
      );
    return response;
  }
  discover() {
    if (this.current && !this.current.aborted) return Promise.reject(failure("plan-pending"));
    if (this.loading) return this.loading;
    const signal = AbortSignal.any([this.generation.signal, AbortSignal.timeout(this.timeout)]);
    const job = this.load(signal).finally(() => {
      if (this.loading === job) this.loading = undefined;
    });
    this.loading = job;
    return job;
  }
  private async load(signal: AbortSignal) {
    try {
      const response = await this.send(signal);
      const catalog = Catalog.safeParse(
        await untilAbort(
          response.json().catch(() => null),
          signal,
        ),
      );
      signal.throwIfAborted();
      if (!catalog.success) throw failure("bad-response");
      const seen = new Set<string>();
      this.models = catalog.data.models.flatMap((row) => {
        const item = Visible.safeParse(row);
        if (!item.success || seen.has(item.data.slug)) return [];
        seen.add(item.data.slug);
        return [{ slug: item.data.slug, name: item.data.display_name }];
      });
      const lost = !!this.selected && !seen.has(this.selected);
      if (lost) {
        this.loseModel();
        this.revision++;
      }
      this.account.reportUsage(undefined);
      this.version++;
      this.changed(lost);
    } catch (e) {
      this.issue(e, signal);
    }
  }
  private async *stream(
    request: GenerateRequest,
    outer: AbortSignal,
    count?: number,
  ): AsyncGenerator<string, string> {
    const signal = AbortSignal.any([outer, this.generation.signal, AbortSignal.timeout(this.timeout)]);
    if (signal.aborted) throw new GenerationCancelledError();
    this.check();
    if (this.loading || (this.current && !this.current.aborted)) throw failure("plan-pending");
    this.current = signal;
    try {
      if (!this.selected) {
        await untilAbort(this.account.accessToken(), signal);
        signal.throwIfAborted();
        throw failure("plan-model");
      }
      const { system, user } = prompt(request, count);
      const response = await this.send(
        signal,
        JSON.stringify({
          model: this.selected,
          instructions: system,
          input: [{ role: "user", content: user }],
          store: false,
          stream: true,
        }),
      );
      const mime = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
      if (!response.body || (mime !== undefined && mime !== "text/event-stream"))
        throw failure("bad-response");
      const text = yield* answer(response.body, signal, { requireEnvelope: mime === undefined });
      signal.throwIfAborted();
      this.account.reportUsage(undefined);
      return text;
    } catch (e) {
      return this.issue(e, signal);
    } finally {
      if (this.current === signal) this.current = undefined;
    }
  }
  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent> {
    const epoch = this.generation.signal;
    if (signal.aborted) throw new GenerationCancelledError();
    yield { type: "start", note: null };
    if (epoch.aborted) throw new GenerationCancelledError();
    const stream = this.stream(request, signal);
    try {
      for (;;) {
        const next = await stream.next();
        if (epoch.aborted || signal.aborted) throw new GenerationCancelledError();
        if (next.done) {
          const text = extractPlainText(next.value, request.text);
          if (!text.trim()) throw failure("bad-response");
          yield { type: "done", text };
          return;
        }
        yield { type: "delta", text: next.value };
      }
    } finally {
      await stream.return("");
    }
  }
  async generateAlternatives(request: GenerateRequest, count: number, signal: AbortSignal) {
    const epoch = this.generation.signal;
    const stream = this.stream(request, signal, count);
    for (;;) {
      const next = await stream.next();
      if (epoch.aborted || signal.aborted) throw new GenerationCancelledError();
      if (next.done) return parseAlternatives(next.value, request.text, count);
    }
  }
}
