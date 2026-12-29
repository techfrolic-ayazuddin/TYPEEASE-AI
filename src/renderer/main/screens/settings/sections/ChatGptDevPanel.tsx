import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { CHATGPT_PROBLEM_TEXT, type PlanView } from "../../../../../shared/chatgpt";
import { usePlan } from "./usePlan";
import { AI_ERROR_COPY } from "../../../../../shared/ai/errors";
import { Button } from "../../../../../shared/ui/Button";
import { Card } from "../../../../../shared/ui/Card";
import { MenuPopover } from "../../../../../shared/ui/MenuPopover";
import { useSettingsStore } from "../../../stores/settingsStore";
import logo from "./chatgpt-logo-white.svg";

function masked(email?: string) {
  if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) return "";
  const [local, domain] = email.split("@");
  return (local.length > 1 ? local[0] : "") + "•••@" + domain;
}

function Welcome({
  choose,
  keep,
  manage,
  error,
  busy,
}: {
  choose: () => void;
  keep: () => void;
  manage: () => void;
  error: string;
  busy: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="plan-welcome"
      onCancel={(e) => {
        e.preventDefault();
        keep();
      }}
      className="m-auto w-[440px] space-y-4 rounded-xl border border-line bg-surface-1 p-6 text-body text-fg shadow-lg backdrop:bg-black/40"
    >
      <h2 id="plan-welcome" className="text-lg font-semibold">
        ChatGPT is connected
      </h2>
      <p className="leading-relaxed text-fg-muted">
        Eligible writing requests can use your ChatGPT plan. Plan limits apply. Manage usage in ChatGPT
        settings. Voice transcription still needs its own provider.
      </p>
      <Button fullWidth disabled={busy} onClick={choose}>
        Use ChatGPT for Writing
      </Button>
      <div className="flex flex-wrap justify-between gap-1">
        <Button variant="secondary" size="sm" disabled={busy} onClick={keep}>
          Keep Current Provider
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={manage}>
          Manage usage <ExternalLink />
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}

function Models({ plan, select }: { plan: PlanView; select: (model: string) => void }) {
  const [open, toggle] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={button}
        aria-label="ChatGPT model"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!plan.models.length}
        className="max-w-full justify-between sm:w-56"
        variant="secondary"
        onClick={() => toggle(!open)}
      >
        <span className="truncate">
          {plan.models.find((m) => m.slug === plan.model)?.name || "Choose a model"}
        </span>
        <ChevronDown />
      </Button>
      {open && (
        <MenuPopover label="ChatGPT model" anchor={button} onClose={() => toggle(false)}>
          {plan.models.map((m) => (
            <button
              type="button"
              key={m.slug}
              role="menuitemradio"
              aria-checked={m.slug === plan.model}
              className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-small text-fg [overflow-wrap:anywhere] hover:bg-overlay focus-visible:bg-overlay-strong"
              onClick={() => {
                toggle(false);
                button.current?.focus();
                select(m.slug);
              }}
            >
              {m.name}
              {plan.model === m.slug && <Check className="size-4 shrink-0" />}
            </button>
          ))}
        </MenuPopover>
      )}
    </>
  );
}

export function ChatGptSignIn({ busy, connect }: { busy: boolean; connect: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <button
        type="button"
        data-oai-siwc-button=""
        className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-black px-5 text-small font-medium text-white ring-1 ring-line-strong hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
        disabled={busy}
        onClick={connect}
      >
        <img alt="" width="20" height="20" src={logo} />
        Continue with ChatGPT
      </button>
      <p className="min-w-56 flex-1 text-small text-fg-muted">
        Use your eligible ChatGPT plan without entering an API key. Plan limits apply.
      </p>
    </div>
  );
}

export function AccountPanel({ provider, setup }: { provider: string; setup?: boolean }) {
  const connection = usePlan();
  return <AccountSettings provider={provider} setup={setup} connection={connection} />;
}

export function AccountSettings({
  provider,
  setup = false,
  connection,
}: {
  provider: string;
  setup?: boolean;
  connection: ReturnType<typeof usePlan>;
}) {
  const { state: s, plan: p, error, pending, run, auth, cancel } = connection;
  const speech = useSettingsStore((x) => x.settings.voice.provider);
  const [intent, setIntent] = useState<"writing" | "formatting" | null>(null);
  const [remove, setRemove] = useState(false);
  const allowed = s.available && s.planPermission;
  const ready = allowed && (s.status === "connected" || s.problem === "usage-check-failed") && !p.problem;
  const busy = !!pending || !!s.attempt || s.status === "refreshing";
  const loading = !!s.attempt || pending === "connect" || s.status === "refreshing";
  const limited = p.problem === "plan-limit" || s.problem === "usage-limit";
  const usage = () => void run({ type: "usage" });
  const apply = (model: string, writing = p.writing, formatting = p.formatting) =>
    void run({ type: "configure", model, writing, formatting, version: p.version });
  function choose(target: "writing" | "formatting", on: boolean) {
    setIntent(null);
    if (!on && !p[target]) return;
    if (on && !p.model) {
      setIntent(target);
      if (!p.models.length) void run({ type: p.welcome ? "start-writing" : "discover" });
      else if (p.welcome) void run({ type: "acknowledge" });
      return;
    }
    apply(p.model, target === "writing" ? on : p.writing, target === "formatting" ? on : p.formatting);
  }
  const problem =
    error ||
    (s.problem && CHATGPT_PROBLEM_TEXT[s.problem]) ||
    (p.problem && AI_ERROR_COPY[p.problem].message) ||
    (s.status === "expired"
      ? "Your session has expired. Please sign in again."
      : s.status === "reconnection-required"
        ? "Please reconnect your ChatGPT account."
        : s.status === "connected-without-plan"
          ? "Plan permission missing. Reconnect and allow plan use, or choose an API key."
          : p.missingModel
            ? "Your selected model is no longer available. Choose another model."
            : !s.available && (p.writing || p.formatting)
              ? "ChatGPT is unavailable in this build. Selected requests are paused. Choose an API key explicitly to use it instead."
              : !allowed && (p.writing || p.formatting)
                ? "ChatGPT is disconnected. Requests to it are paused."
                : "");
  const routes = (key: "writing" | "formatting", label: string) => (
    <div className="flex flex-wrap items-center justify-between gap-2" role="group" aria-label={label}>
      <span className="font-medium text-fg">{label}</span>
      <div className="flex flex-wrap items-center gap-1">
        {s.available && (
          <Button
            size="sm"
            variant={p[key] ? "primary" : "ghost"}
            aria-pressed={p[key]}
            disabled={busy || !ready}
            onClick={() => choose(key, true)}
          >
            ChatGPT
          </Button>
        )}
        <Button
          size="sm"
          className="max-w-full"
          variant={!p[key] ? "secondary" : "ghost"}
          disabled={busy || (!p[key] && intent !== key)}
          aria-pressed={!p[key]}
          onClick={() => choose(key, false)}
        >
          <span className="truncate">API key · {provider}</span>
        </Button>
      </div>
    </div>
  );
  if (setup && !s.available) return null;
  const account = (
    <div className="space-y-3 text-small text-fg-muted [overflow-wrap:anywhere]">
      {loading ? (
        <div className="flex flex-wrap items-center gap-3" role="status">
          <Loader2 className="size-4 motion-safe:animate-spin" />
          {s.status === "awaiting-browser"
            ? "Complete sign-in in your browser."
            : s.status === "refreshing" || s.account
              ? "Reconnecting…"
              : "Starting sign-in…"}
          {s.attempt && (
            <Button variant="secondary" size="sm" onClick={cancel}>
              Cancel
            </Button>
          )}
        </div>
      ) : (
        <>
          {problem && (
            <p
              role="alert"
              className="rounded-md border border-line bg-surface-2 px-3 py-2 leading-relaxed text-fg"
            >
              {problem}
            </p>
          )}
          {s.available && (
            <>
              {s.account && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div role="status">
                    <div className="font-semibold text-fg">
                      {s.account.name?.includes("@") ? masked(s.account.name) : s.account.name || "ChatGPT"}{" "}
                      <span className="font-normal text-fg-muted">{masked(s.account.email)}</span>
                    </div>
                    <div className="mt-1">
                      {s.status === "expired"
                        ? "Session expired"
                        : s.status === "reconnection-required" || s.status === "error"
                          ? "Sign in again"
                          : "Connected"}{" "}
                      ·{" "}
                      {allowed && p.problem !== "plan-permission"
                        ? "Plan permission granted"
                        : "Plan permission unavailable"}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={limited ? "primary" : "secondary"}
                    disabled={busy}
                    onClick={usage}
                  >
                    Manage usage <ExternalLink />
                  </Button>
                </div>
              )}
              {!s.account && !s.remembered && s.problem !== "credentials-unreadable" && (
                <ChatGptSignIn
                  busy={busy}
                  connect={() => {
                    setIntent(null);
                    void auth("connect");
                  }}
                />
              )}
              {ready && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Models
                      plan={p}
                      select={(m) => {
                        apply(m, p.writing || intent === "writing", p.formatting || intent === "formatting");
                        setIntent(null);
                      }}
                    />
                    <Button
                      size="sm"
                      variant={p.models.length ? "ghost" : "secondary"}
                      loading={pending === "discover" || pending === "start-writing"}
                      disabled={busy}
                      onClick={() => void run({ type: "discover" })}
                    >
                      <RefreshCw />
                      Refresh Models
                    </Button>
                  </div>
                  {!p.model && (
                    <p role="status">
                      {intent
                        ? "Choose a model to use ChatGPT for " +
                          (intent === "writing" ? "writing." : "Smart Formatting.")
                        : "Refresh models and choose one to start."}
                    </p>
                  )}
                  {setup && (
                    <Button
                      disabled={busy || !!(p.writing && p.model)}
                      onClick={() => choose("writing", true)}
                    >
                      {p.writing && p.model ? "Using ChatGPT plan" : "Use ChatGPT for Writing"}
                    </Button>
                  )}
                </>
              )}
              {limited && (
                <Button size="sm" variant="secondary" onClick={() => void run({ type: "resume" })}>
                  Resume after checking usage
                </Button>
              )}
              {(s.account || s.remembered || s.problem === "credentials-unreadable") && (
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setIntent(null);
                      void auth("connect");
                    }}
                  >
                    Reconnect
                  </Button>
                  {s.account && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setIntent(null);
                        void auth("disconnect");
                      }}
                    >
                      Sign Out
                    </Button>
                  )}
                  {!setup && (s.account || s.remembered || s.problem === "credentials-unreadable") && (
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRemove(!remove)}>
                      Remove Account
                    </Button>
                  )}
                </div>
              )}
              {remove && (
                <div className="space-y-2" role="group" aria-label="Confirm removal">
                  <p>
                    Sign out and forget the saved account and model on this PC? API keys, history and other
                    app data stay here.
                  </p>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    onClick={() => {
                      setRemove(false);
                      void auth("forget");
                    }}
                  >
                    Confirm removal
                  </Button>{" "}
                  <Button size="sm" variant="ghost" onClick={() => setRemove(false)}>
                    Cancel
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {p.welcome && ready && !loading && !intent && (
        <Welcome
          choose={() => choose("writing", true)}
          keep={() => void run({ type: "acknowledge" })}
          manage={usage}
          busy={busy}
          error={error}
        />
      )}
    </div>
  );
  if (setup) return account;
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-fg">Writing provider</h2>
        <p className="mt-1 text-small text-fg-muted">
          Selected text, instructions and style go to your chosen provider. API requests may cost money.
        </p>
      </div>
      <Card padding="sm" className="space-y-3 text-small">
        {s.available && <div className="border-b border-line-subtle pb-4">{account}</div>}
        {routes("writing", "Writing")}
        {!s.available && problem && account}
        {routes("formatting", "Smart Formatting")}
        <div className="flex flex-wrap justify-between gap-2 font-medium">
          Voice transcription <span>{speech === "groq" ? "Groq" : "OpenAI"} · Separate API key</span>
        </div>
        <p className="text-fg-muted">
          Recorded audio goes to the transcription provider. Optional formatting sends the transcript
          separately. A ChatGPT plan cannot transcribe audio here.
        </p>
      </Card>
      {s.available && (
        <details className="text-small text-fg-muted">
          <summary className="cursor-pointer font-medium text-fg">Account privacy and sign-out</summary>
          <p className="mt-2 leading-relaxed">
            Windows encrypts saved credentials on this PC. Sign Out ends the local session and asks OpenAI to
            revoke access. Remove Account also forgets the saved identity. Neither deletes history, API keys
            or other app data. Check connected apps in ChatGPT to confirm remote access.
          </p>
        </details>
      )}
    </div>
  );
}
