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
  return keys ? <KeyCombo keys={keys.replace(/^Control/, "Ctrl").split("+")} /> : "Unassigned";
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
  const { settings, loaded, error } = useSettingsStore();
  const { selection, voice, privacy } = settings;
  const openSettings = useStore((s) => s.openSettings);
  const [progress, setProgress] = useState(() => readGuide());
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
  }, [progress?.state, progress?.step]);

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
              {!activity && <Button onClick={() => go(2)}>Try a sample</Button>}
              <Button variant="secondary" onClick={() => go(g.state === "finished" ? 1 : step)}>
                {g.state === "finished" ? "Reopen guide" : step === 1 ? "Open guide" : "Resume guide"}
              </Button>
            </div>
            {!activity && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={() => go(ready ? 6 : 4)}>
                  {ready ? "Improve your first sentence" : "Connect an AI provider"} <ArrowRight />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openSettings("shortcuts")}>
                  <Keyboard /> Configure shortcuts
                </Button>
              </div>
            )}
            {warning}
          </Card>
        </div>
        {children}
      </>
    );

  return (
    <section
      aria-labelledby="guide-title"
      className="mx-auto max-w-3xl space-y-5 pt-3 [overflow-wrap:anywhere]"
    >
      <div className="flex items-center justify-between gap-4">
        <span className="text-small font-medium text-accent-fg">Setup guide · {step} of 8</span>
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
                Select text in a Windows editor. Review the changes, then copy them or apply them where
                supported.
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
              <p>Prepared offline example — no AI request is made.</p>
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
                  <strong className="text-fg">On this PC.</strong> Windows encrypts saved keys. Preferences
                  and activity details such as app, time and action can remain locally even with history off.
                  Copied text may enter Windows clipboard history or sync.
                </p>
                <p>
                  <strong className="text-fg">Sent for processing.</strong> Writing sends the selection,
                  instructions, preferences and all enabled Personal Dictionary entries. Optional
                  transcription sends audio to your voice provider. Providers may retain data and charge for
                  requests and retries.
                </p>
              </div>
              <PrivacySection guide />
            </>
          )}
          {step === 4 && chosen && (
            <>
              <p>TypeEase AI connects to an AI provider using your own API key.</p>
              <p className="text-small">
                A key is a private code that lets TypeEase use your account. Edits may cost money. Keep your
                key secret.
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
                  {chosen.provider.id === "custom" ? "API format guide" : chosen.provider.name + " setup"}{" "}
                  <ExternalLink className="size-4" aria-hidden="true" />
                </a>
              </div>
              <p className="text-small">
                Check API prices and available credits first. A ChatGPT subscription does not include API
                usage. Choosing here leaves your default unchanged.
              </p>
            </>
          )}
          {step === 5 && chosen && (
            <>
              <p>
                Set up {chosen.name} in the secure connection panel. The model is the AI that edits your text.
              </p>
              <ol className="list-decimal space-y-2 pl-5 text-small">
                <li>
                  {chosen.provider.id === "custom"
                    ? "Verify your endpoint and obtain a key from its operator."
                    : "Use Get a key to open the provider’s site and create an API key."}
                </li>
                <li>Enter it in API key and save. Windows encrypts the key locally.</li>
                <li>
                  Test connection, then Refresh models. Both send credentials to the provider without your
                  writing. Check pricing before connecting.
                </li>
                <li>Choose a text model your plan covers. Select Make default if needed.</li>
              </ol>
              <div role="status" className="space-y-1 rounded-lg bg-surface-2 p-4 text-small">
                <p className="font-medium text-fg">
                  {chosen.name} · {chosen.status.selectedModel || "No model selected"}
                  {chosen.isDefault && " · Default"}
                </p>
                <p>{accessSummary(chosen.status)}</p>
                {!ai.encryptionAvailable && <p>Windows encryption unavailable. Key saving is disabled.</p>}
              </div>
              <Button variant="secondary" onClick={() => setDrawer(true)}>
                Configure {chosen.name}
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
                {g.practiced && <p className="font-medium text-accent-fg">Notepad edit completed</p>}
              </div>
              {!ready && (
                <Button variant="secondary" onClick={() => go(4)}>
                  Connect an AI provider
                </Button>
              )}
              <p className="text-small">
                Only proceed with a valid key if you agree to send this selection, instructions, preferences
                and enabled dictionary to {current?.name}. Opening the popup can start a paid edit. Changing
                modes or retries may cost extra.
              </p>
              <ol className="list-decimal space-y-3 pl-5 text-small">
                <li>
                  In a blank, unsaved Notepad document, type and select this sentence.
                  <p className="mt-1 font-medium text-fg">{PRACTICE_SENTENCE}</p>
                </li>
                <li>
                  {selection.hotkeyEnabled ? (
                    <>Press {capture} to capture the selection.</>
                  ) : (
                    "Capture shortcut is off. Check Settings → Shortcuts."
                  )}
                  {selection.showButton && " You can also click Improve if it appears."}
                </li>
                <li>
                  Choose Fix Grammar and review the result. Use Apply if the selection still passes
                  verification, or Copy and paste manually.
                </li>
              </ol>
              <p className="text-small">
                Try the same steps in other supported editors. Permissions and replacement can vary by field.
              </p>
            </>
          )}
          {step === 7 && (
            <>
              <dl className="divide-y divide-line-subtle text-small">
                {[
                  {
                    name: "Capture selected text",
                    keys: capture,
                    detail: "Open writing tools for a selection.",
                  },
                  {
                    name: "Push-to-Talk",
                    keys: binding(voice.shortcut),
                    detail: "Hold to dictate. Release to stop.",
                  },
                  {
                    name: "Hands-free",
                    keys: binding(voice.handsFreeShortcut ?? ""),
                    detail: "Opt in by assigning keys. Press once to start, again to stop.",
                  },
                  {
                    name: "Manual Voice typing",
                    keys: "Title bar",
                    detail: "Open Voice typing, then start recording yourself.",
                  },
                ].map((row) => (
                  <div key={row.name} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <dt className="font-medium text-fg">{row.name}</dt>
                      <dd>{row.detail}</dd>
                    </div>
                    <dd>{row.keys}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-small">
                Voice typing is optional and still under physical evaluation. Voice shortcuts are{" "}
                {voice.enabled ? "enabled" : "off"}. Check availability in Settings, then return to Dashboard.
              </p>
              <Button variant="secondary" onClick={() => openSettings("shortcuts")}>
                <Keyboard /> Configure shortcuts
              </Button>
            </>
          )}
          {step === 8 && (
            <>
              <div role="status" className="divide-y divide-line-subtle text-small">
                {[
                  ["Offline grammar example", taskStatus(g, 2, !!g.sample)],
                  [
                    "Writing history",
                    privacy.reviewRequired ? "Review required" : privacy.keepHistory ? "On" : "Off",
                  ],
                  ["Default provider key", taskStatus(g, 5, !!current?.status.configured)],
                  ["Notepad grammar edit", taskStatus(g, 6, !!g.practiced)],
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
                  Explore writing tools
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
