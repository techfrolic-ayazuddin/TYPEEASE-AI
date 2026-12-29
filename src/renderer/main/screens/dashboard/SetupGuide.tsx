import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, CheckCircle2, ExternalLink, Keyboard, Languages, Mic, WandSparkles } from "lucide-react";
import { DEFAULT_SETTINGS } from "../../../../shared/settings/settings";
import { PRACTICE_SENTENCE } from "../../../../shared/first-writing";
import { Button } from "../../../../shared/ui/Button";
import { Card } from "../../../../shared/ui/Card";
import { KeyCombo } from "../../../../shared/ui/Kbd";
import { useSettingsStore } from "../../stores/settingsStore";
import { useStore } from "../../stores/uiStore";
import { useAIState } from "../../voice/useAIState";
import { usePlan } from "../settings/sections/usePlan";
import { AccountPanel } from "../settings/sections/ChatGptDevPanel";
import { PrivacySection } from "../settings/sections/PrivacySection";
import { viewFor } from "../settings/sections/ai/model";
import { ProviderDrawer } from "../settings/sections/AiSection";
import { accessSummary } from "../settings/sections/ai/access";
import {
  GUIDE_KEY,
  advance,
  freshProfile,
  guideSchema,
  initialGuide,
  readGuide,
  taskStatus,
  type GuideProgress,
} from "./guide";

// Keep protocol details in the advanced drawer. Provider names and links come from AIState.
const providerHints: Record<string, string> = {
  openai: "Use GPT writing models with an OpenAI API account.",
  google: "Use Gemini with a key from Google AI Studio.",
  anthropic: "Use Claude with an Anthropic API key.",
  openrouter: "Choose models from several providers through one OpenRouter account.",
  qwen: "Use Qwen through Model Studio. Choose the region that issued your key.",
  zai: "Use GLM writing models with a Z.ai key.",
  deepseek: "Use DeepSeek with a key from the DeepSeek platform.",
  groq: "Choose a Groq writing model. Voice transcription is set up separately.",
  xai: "Use Grok with your xAI API account and credits.",
  cerebras: "Use open models through your Cerebras account.",
  mistral: "Use Mistral writing models with a Mistral API key.",
  custom: "Advanced setup for a server you trust. Check its address before sharing a key or text.",
};

const titles = [
  "Welcome to TypeEase AI",
  "Try a grammar fix",
  "Choose what stays on this PC",
  "Choose your writing provider",
  "Connect your account",
  "Improve your first sentence",
  "Know your shortcuts",
  "Your setup at a glance",
];

function binding(keys: string) {
  return keys ? <KeyCombo keys={keys.replace(/^Control/, "Ctrl").split("+")} /> : "Not set";
}

function priorProfile() {
  try {
    return !!localStorage.getItem("typeease-ui-state");
  } catch {
    return true;
  }
}
const prior = priorProfile();

export function SetupGuide({ activity, children }: { activity: boolean | null; children: ReactNode }) {
  const ai = useAIState();
  const { plan, state: account } = usePlan();
  const { settings, loaded, error } = useSettingsStore();
  const { selection, voice, privacy } = settings;
  const openSettings = useStore((s) => s.openSettings);
  const [progress, setProgress] = useState(() => readGuide());
  const advanced = progress?.detailed ?? false;
  const [storageError, setStorageError] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!progress && loaded && ai && activity !== null) {
      const existing = prior || !!error || JSON.stringify(settings) !== JSON.stringify(DEFAULT_SETTINGS);
      setProgress(initialGuide(!freshProfile(ai, existing, activity)));
    }
  }, [progress, ai, activity, loaded, settings, error]);

  useEffect(() => {
    if (!progress) return;
    if (ai?.practiceCompleted && !progress.practiced) {
      setProgress({ ...progress, practiced: true });
      return;
    }
    try {
      localStorage.setItem(GUIDE_KEY, JSON.stringify(guideSchema.parse(progress)));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [progress, ai?.practiceCompleted]);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    document.getElementById("main-content")?.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [progress?.state, progress?.step, advanced]);

  if (!ai || !loaded || !progress) return <>{children}</>;
  const g = progress;
  const step = g.step;
  const chosen = viewFor(ai, g.provider ?? ai.activeProvider);
  const current = viewFor(ai, ai.activeProvider);
  const ready = !!current?.status.configured && !!current.status.selectedModel;
  const capture = selection.hotkeyEnabled ? binding(selection.captureShortcut) : "Off";
  const change = (patch: Partial<GuideProgress>) => {
    moveFocus.current = true;
    setProgress({ ...g, ...patch });
  };
  const go = (next: number) => change({ state: "open", step: next });
  const warning = storageError && <p role="alert">Guide progress could not be saved on this PC.</p>;

  if (g.state !== "open")
    return (
      <>
        <div className="mb-5">
          <Card padding="md">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <h2 ref={heading} tabIndex={-1} className="font-semibold focus-visible:outline-accent">
                  {activity ? "Writing shortcuts" : "Start with a sentence"}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-small text-fg-muted">
                  Capture selected text {capture}
                </div>
              </div>
              {!activity && (
                <Button
                  onClick={() => {
                    change({ state: "open", step: 2, detailed: false });
                  }}
                >
                  Try a sample
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => {
                  if (g.state === "finished") change({ state: "open", step: 1, detailed: false });
                  else go(step);
                }}
              >
                {g.state === "finished" ? "Reopen guide" : step === 1 ? "Open guide" : "Resume guide"}
              </Button>
            </div>
            {!activity && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={() => go(ready ? 6 : 4)}>
                  {ready ? "Improve your first sentence" : "Connect an AI provider"} <ArrowRight />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openSettings("shortcuts")}>
                  <Keyboard /> Change shortcuts
                </Button>
              </div>
            )}
            {warning}
          </Card>
        </div>
        {children}
      </>
    );

  const page = step <= 2 ? 1 : step <= 5 ? 2 : 3;
  const sample = (
    <div className="space-y-2 rounded-lg bg-surface-2 p-4 text-fg">
      <div className="flex items-center justify-between text-small font-medium text-fg-muted">
        Offline demo <span>No text is sent</span>
      </div>
      <p className={step === 2 ? "text-fg-muted" : ""}>Yesterday I have send the updated design to client.</p>
      {step === 2 && (
        <p role="status" className="border-t border-line pt-2 font-medium text-accent-fg">
          Yesterday, I sent the updated design to the client.
        </p>
      )}
    </div>
  );
  if (!advanced)
    return (
      <section
        aria-labelledby="guide-title"
        className="mx-auto max-w-2xl space-y-4 pt-3 text-body leading-relaxed text-fg-muted [overflow-wrap:anywhere]"
      >
        <div className="flex items-center gap-3 text-small font-medium text-accent-fg">
          <span>Welcome to TypeEase AI</span>
          <span className="flex gap-1" aria-hidden="true">
            {[1, 2, 3].map((i) => (
              <span
                key={i}
                className={"h-1 w-6 rounded-full " + (i <= page ? "bg-accent" : "bg-surface-3")}
              />
            ))}
          </span>
          {page} of 3
        </div>
        <h1
          id="guide-title"
          tabIndex={-1}
          ref={heading}
          className="text-2xl font-semibold tracking-tight text-fg focus-visible:outline-accent"
        >
          {page === 1
            ? "Write better. Anywhere."
            : page === 2
              ? "Choose how you want to connect."
              : "You’re ready to write."}
        </h1>
        {page === 1 ? (
          <>
            <p>
              Improve a draft, translate text or turn speech into a clear message in supported Windows apps.
            </p>
            {sample}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => go(4)}>
                Get Started <ArrowRight />
              </Button>
              <Button variant="secondary" onClick={() => go(step === 2 ? 1 : 2)}>
                {step === 2 ? "Show original" : "Try Offline Demo"}
              </Button>
              <Button variant="ghost" onClick={() => change({ state: "skipped" })}>
                Set Up Later
              </Button>
            </div>
          </>
        ) : page === 2 ? (
          <>
            <div className="divide-y divide-line-subtle rounded-lg border border-line bg-surface-1 px-4 [&>*]:py-4">
              <AccountPanel provider={current?.name ?? "provider"} setup />
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  onClick={() => {
                    change({ state: "open", step: 4, detailed: true });
                  }}
                >
                  Connect with API Key
                </Button>
                <p className="min-w-48 flex-1 text-small">
                  Use OpenAI, OpenRouter, Groq or another provider. API charges may apply.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="secondary" onClick={() => go(2)}>
                  Explore Offline
                </Button>
                <p className="min-w-48 flex-1 text-small">See a sample edit without an account.</p>
              </div>
            </div>
            <p className="text-small">
              When you request an edit, your selected text and instructions go to the chosen provider. You can
              change this in Settings → AI.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => go(8)}>
                Continue <ArrowRight />
              </Button>
              <Button variant="secondary" onClick={() => go(1)}>
                Back
              </Button>
            </div>
          </>
        ) : (
          <>
            <ol className="list-decimal space-y-3 pl-5 text-fg marker:text-fg-muted">
              <li>Select a piece of text in a supported editor.</li>
              <li>
                {selection.hotkeyEnabled ? (
                  <>Press {capture} to open TypeEase AI.</>
                ) : (
                  "Turn on Capture selected text in Shortcuts."
                )}
              </li>
              <li>Choose Improve Writing, Translate or another action.</li>
              <li>Review the result before choosing Apply.</li>
            </ol>
            <p className="text-small">
              {plan.writing
                ? plan.model && !plan.problem && account.status === "connected"
                  ? "Using ChatGPT plan. Usage limits apply."
                  : "Check your ChatGPT connection in Settings → AI before writing."
                : ready
                  ? "Writing with " + current?.name + " using an API key. Charges may apply."
                  : "Try the offline demo now. Connect a provider in Settings → AI for your own text."}
            </p>
            <details className="text-small">
              <summary className="cursor-pointer font-medium text-fg">Optional Voice Typing</summary>Voice
              Typing needs a separate transcription provider and API key. Set it up in Voice Typing.
            </details>
            {revealed && (
              <div role="status" className="rounded-lg bg-surface-2 p-4">
                Offline demo · No text is sent<p>Yesterday I have send the updated design to client.</p>
                <p className="font-medium text-accent-fg">
                  Yesterday, I sent the updated design to the client.
                </p>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => change({ state: "finished" })}>Open TypeEase AI</Button>
              <Button variant="secondary" onClick={() => setRevealed(!revealed)}>
                {revealed ? "Hide demo" : "Try It Now"}
              </Button>
              <Button variant="ghost" onClick={() => openSettings("shortcuts")}>
                Customize Shortcuts
              </Button>
            </div>
          </>
        )}
        {warning}
        <div className="flex flex-wrap items-center gap-2 border-t border-line-subtle pt-3">
          {page === 3 && (
            <Button size="sm" variant="ghost" onClick={() => go(4)}>
              Back
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              change({ detailed: true });
            }}
          >
            Detailed setup guide
          </Button>
          {page !== 1 && (
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => change({ state: "paused" })}>
              Resume later
            </Button>
          )}
        </div>
      </section>
    );
  return (
    <section
      aria-labelledby="guide-title"
      className="mx-auto max-w-3xl space-y-5 pt-3 [overflow-wrap:anywhere]"
    >
      <div className="flex items-center justify-between gap-4">
        <span className="text-small font-medium text-accent-fg">Detailed setup · {step} of 8</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            change({ detailed: false });
          }}
        >
          Quick setup
        </Button>
        {step > 1 && (
          <Button variant="ghost" size="sm" onClick={() => change({ state: "paused" })}>
            Resume later
          </Button>
        )}
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {titles.map((t, i) => (
          <span key={t} className={"h-1 flex-1 rounded-full " + (i < step ? "bg-accent" : "bg-surface-3")} />
        ))}
      </div>
      <Card padding="md">
        <div className="space-y-5 p-2 text-body leading-relaxed text-fg-muted">
          <h1
            id="guide-title"
            ref={heading}
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight text-fg focus-visible:outline-accent"
          >
            {titles[step - 1]}
          </h1>
          {step === 1 && (
            <>
              <p className="font-medium text-accent-fg">Write Anywhere. Improve Everywhere.</p>
              <p>
                Select text in any Windows app. Check the suggestion, then copy it or put it in place of your
                text.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                {(
                  [
                    [WandSparkles, "Improve writing", "Fix grammar or change the tone."],
                    [Languages, "Write across languages", "Translate or change scripts."],
                    [Mic, "Optional voice typing", "Speak a draft and review it."],
                  ] as const
                ).map(([Glyph, title, body]) => {
                  return (
                    <div key={title} className="space-y-2 rounded-lg bg-surface-2 p-4 text-small">
                      <Glyph aria-hidden="true" className="size-5 text-accent-fg" />
                      <p className="font-semibold text-fg">{title}</p>
                      <p>{body}</p>
                    </div>
                  );
                })}
              </div>
              <p className="text-small">
                Try a prepared sentence offline. For your own text, connect a provider later.
              </p>
            </>
          )}
          {step === 2 && (
            <>
              <p>This example is built in. Nothing is sent to an AI service.</p>
              <div className="rounded-lg bg-surface-2 p-4">
                <p className="mb-1 text-label">Original</p>
                <p className="text-lg text-fg">The files is ready for review.</p>
              </div>
              <Button
                variant="secondary"
                onClick={() => {
                  setRevealed(true);
                  setProgress({ ...g, sample: true });
                }}
              >
                <WandSparkles /> Fix Grammar
              </Button>
              <div role="status" aria-live="polite">
                {revealed && (
                  <div className="space-y-2 rounded-lg bg-accent-soft p-4">
                    <p className="text-label text-accent-fg">Prepared result</p>
                    <p className="text-lg text-fg">The files are ready for review.</p>
                    <p className="text-small">
                      <del>is</del> → <ins className="font-semibold text-accent-fg">are</ins> · “Files” is
                      plural, so the verb changes.
                    </p>
                  </div>
                )}
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <div className="space-y-2 text-small">
                <p>
                  <strong className="text-fg">Stays on this PC.</strong> Windows encrypts your API keys. Your
                  settings and activity details such as app, time and action are saved here, even with history
                  off. Text you copy may also appear in Windows clipboard history or sync.
                </p>
                <p>
                  <strong className="text-fg">Sent to your AI provider.</strong> Your selected text,
                  instructions, writing style and personal dictionary (when it is on). Voice typing, if you
                  use it, sends your recording. Providers may keep this data and charge for each request.
                </p>
              </div>
              <PrivacySection guide />
            </>
          )}
          {step === 4 && chosen && (
            <>
              <p>TypeEase AI connects to an AI provider using your own API key.</p>
              <p className="text-small">
                A key is a private code that lets TypeEase AI use your account. Requests may cost money. Keep
                your key secret.
              </p>
              <label className="block space-y-2">
                <span className="block text-small font-medium text-fg">
                  Choose an account you already use
                </span>
                <select
                  className="w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-fg focus-visible:ring-2 focus-visible:ring-accent"
                  value={chosen.provider.id}
                  onChange={(e) => {
                    const provider = ai.providers.find((p) => p.id === e.target.value);
                    if (provider) setProgress({ ...g, provider: provider.id });
                  }}
                >
                  {ai.providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="space-y-2 rounded-lg bg-surface-2 p-4 text-small">
                <p>{providerHints[chosen.provider.id] ?? chosen.provider.description}</p>
                <a
                  className="inline-flex items-center gap-2 font-medium text-accent-fg underline"
                  href={chosen.provider.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {chosen.provider.id === "custom"
                    ? "What is needed"
                    : "Get a key from " + chosen.provider.name}{" "}
                  <ExternalLink className="size-4" aria-hidden="true" />
                </a>
              </div>
              <p className="text-small">
                Check the prices first. A ChatGPT subscription does not include API usage.
              </p>
            </>
          )}
          {step === 5 && chosen && (
            <>
              <p>Add your {chosen.name} key and choose a model. The model is the AI that edits your text.</p>
              <ol className="list-decimal space-y-2 pl-5 text-small">
                <li>
                  {chosen.provider.id === "custom"
                    ? "Check the address of your server and get a key from the people who run it."
                    : "Use Get a key to open the provider’s website and create an API key."}
                </li>
                <li>Paste it into API key and save. Windows encrypts it on this PC.</li>
                <li>
                  Choose Test connection, then Refresh models. Both send your key to the provider, but none of
                  your text.
                </li>
                <li>Choose a model your account can use, then Use for writing.</li>
              </ol>
              <div role="status" className="space-y-1 rounded-lg bg-surface-2 p-4 text-small">
                <p className="font-medium text-fg">
                  {chosen.name} · {chosen.status.selectedModel || "No model selected"}
                  {chosen.isDefault && " · In use"}
                </p>
                <p>{accessSummary(chosen.status)}</p>
                {!ai.encryptionAvailable && (
                  <p>Windows cannot encrypt your key right now, so it cannot be saved.</p>
                )}
              </div>
              <Button variant="secondary" onClick={() => setDrawer(true)}>
                Set up {chosen.name}
              </Button>
              {drawer && (
                <ProviderDrawer
                  key={chosen.provider.id}
                  view={chosen}
                  focus="connection"
                  encryptionAvailable={ai.encryptionAvailable}
                  onClose={() => setDrawer(false)}
                />
              )}
            </>
          )}
          {step === 6 && (
            <>
              <div role="status" className="space-y-1 rounded-lg bg-surface-2 p-4 text-small">
                <p className="font-medium text-fg">
                  {current?.name} · {current?.status.selectedModel || "No model selected"}
                </p>
                <p>{current && accessSummary(current.status)}</p>
                {g.practiced && <p className="font-medium text-accent-fg">You have done this exercise</p>}
              </div>
              {!ready && (
                <Button variant="secondary" onClick={() => go(4)}>
                  Connect an AI provider
                </Button>
              )}
              <p className="text-small">
                This exercise sends the sentence, your writing style and your personal dictionary (when it is
                on) to {current?.name}. The request, and every new version, may cost money.
              </p>
              <ol className="list-decimal space-y-3 pl-5 text-small">
                <li>
                  In a blank, unsaved Notepad document, type and select this sentence.
                  <p className="mt-1 font-medium text-fg">{PRACTICE_SENTENCE}</p>
                </li>
                <li>
                  {selection.hotkeyEnabled ? (
                    <>Press {capture}.</>
                  ) : (
                    "The shortcut is off. Turn it on in Settings → General."
                  )}
                  {selection.showButton && " You can also click Improve if it appears."}
                </li>
                <li>
                  Choose Fix Grammar and check the result. Then use Apply, or Copy and paste it yourself.
                </li>
              </ol>
              <p className="text-small">
                The same steps work in many other apps. Where Apply is not possible, use Copy.
              </p>
            </>
          )}
          {step === 7 && (
            <>
              <ul className="divide-y divide-line-subtle text-small">
                {[
                  {
                    name: "Capture selected text",
                    keys: capture,
                    detail: "Opens the writing tools. Press it again to use them with the keyboard.",
                  },
                  {
                    name: "Push-to-Talk",
                    keys: binding(voice.shortcut),
                    detail: "Hold while you speak, then release.",
                  },
                  {
                    name: "Hands-free",
                    keys: binding(voice.handsFreeShortcut ?? ""),
                    detail: "Press once to start and again to stop. Choose the keys in Settings.",
                  },
                  {
                    name: "Voice typing button",
                    keys: "Top of this window",
                    detail: "Record, check the text, then copy it.",
                  },
                ].map((row) => (
                  <li key={row.name} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-fg">{row.name}</p>
                      <p>{row.detail}</p>
                    </div>
                    <span>{row.keys}</span>
                  </li>
                ))}
              </ul>
              <p className="text-small">
                Voice typing is optional and still in testing, so check the text before you use it. Voice
                shortcuts are {voice.enabled ? "on" : "off"}.
              </p>
              <Button variant="secondary" onClick={() => openSettings("shortcuts")}>
                <Keyboard /> Change shortcuts
              </Button>
            </>
          )}
          {step === 8 && (
            <>
              <div role="status" className="divide-y divide-line-subtle text-small">
                {[
                  ["Grammar example", taskStatus(g, 2, !!g.sample)],
                  [
                    "Writing history",
                    privacy.reviewRequired ? "Check your choices" : privacy.keepHistory ? "On" : "Off",
                  ],
                  ["API key", taskStatus(g, 5, !!current?.status.configured)],
                  ["First sentence in Notepad", taskStatus(g, 6, !!g.practiced)],
                  ["Capture selected text", capture],
                ].map(([label, value]) => (
                  <div key={String(label)} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{label}</span>
                    <span className="flex items-center gap-1 font-medium text-fg">
                      {value === "Completed" && (
                        <CheckCircle2 className="size-4 text-accent-fg" aria-hidden="true" />
                      )}
                      {value}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-small">
                {current?.name} · {current?.status.selectedModel ?? "No model selected"} ·{" "}
                {current && accessSummary(current.status)}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => go(ready ? 6 : 4)}>
                  {ready ? "Improve your first sentence" : "Connect an AI provider"}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => openSettings("writing-style")}>
                  Set your writing style
                </Button>
                <Button variant="ghost" size="sm" onClick={() => openSettings("general")}>
                  Open settings
                </Button>
              </div>
            </>
          )}
          {warning}
          <div className="flex flex-wrap items-center gap-2 border-t border-line-subtle pt-4">
            {step === 1 ? (
              <>
                <Button onClick={() => go(2)}>
                  Get started <ArrowRight />
                </Button>
                <Button variant="secondary" onClick={() => go(2)}>
                  Try a sample
                </Button>
                <Button variant="ghost" className="ml-auto" onClick={() => change({ state: "skipped" })}>
                  Skip setup
                </Button>
              </>
            ) : (
              <>
                <Button variant="secondary" onClick={() => go(step - 1)}>
                  Back
                </Button>
                {step < 8 && (
                  <Button variant="ghost" onClick={() => change(advance(g, true))}>
                    {step === 6 ? "Skip exercise" : "Skip"}
                  </Button>
                )}
                {step === 8 ? (
                  <Button className="ml-auto" onClick={() => change({ state: "finished" })}>
                    Finish
                  </Button>
                ) : (
                  <Button className="ml-auto" onClick={() => change(advance(g))}>
                    Continue <ArrowRight />
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </Card>
    </section>
  );
}
