import { ProcessingRoute } from "./ProcessingRoute";
import { VoiceLanguageFields } from "./VoiceLanguageFields";
import { VOICE_OUTPUT_LABELS, VOICE_SPOKEN_LABELS } from "../../../shared/voice-languages";
/** Voice workspace: explicit consent and recording, separate original and optional writing review. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Mic } from "lucide-react";
import { Disclosure } from "../../../shared/ui/Disclosure";
import { Drawer } from "../../../shared/ui/Drawer";
import { Button } from "../../../shared/ui/Button";
import { Input } from "../../../shared/ui/Input";
import { Toggle } from "../../../shared/ui/Toggle";
import { useSettingsStore } from "../stores/settingsStore";
import { useStore } from "../stores/uiStore";
import {
  VoiceModeSchema,
  voiceStartErrors,
  type VoiceRecovery,
  type VoiceResult,
  type VoiceSettings,
  type VoiceSuspendReason,
} from "../../../shared/voice";
import { KeptRecording } from "./KeptRecording";
import { microphoneError, VoiceRecorder } from "./recorder";

const modes = {
  original: "Original Transcript",
  improve: "Smart Clean",
  professional: "Professional",
  friendly: "Friendly",
  concise: "Concise",
  custom: "Custom Instructions",
};
const combo = (keys?: string) => (keys ? keys.replace("Control", "Ctrl").replaceAll("+", " + ") : "off");
const control =
  "w-full rounded-md border border-line bg-surface-2 p-2 text-body text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-45";
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-small text-fg-muted">
      {label}
      {children}
    </label>
  );
}
export function VoiceTyping() {
  const open = useStore((s) => s.voiceOpen);
  const setOpen = useStore((s) => s.setVoiceOpen);
  useEffect(() => window.electronAPI.voice.onOpen(() => setOpen(true)), [setOpen]);
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setOpen(true)}
        className="no-drag ml-auto shrink-0"
      >
        <Mic aria-hidden="true" />
        Voice typing
      </Button>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title="Voice typing"
        icon={<Mic />}
        description="Choose how TypeEase handles your words."
        width={520}
      >
        {open && <VoiceWorkspace />}
      </Drawer>
    </>
  );
}
function VoiceWorkspace() {
  const settings = useSettingsStore((s) => s.settings.voice);
  const update = useSettingsStore((s) => s.update);
  const settingsError = useSettingsStore((s) => s.error);
  const [phase, setPhase] = useState<"idle" | "arming" | "recording" | "stopping" | "transcribing" | "improving">("idle");
  const [elapsed, setElapsed] = useState(0),
    [level, setLevel] = useState(0);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [original, setOriginal] = useState(""),
    [result, setResult] = useState("");
  const instruction = settings.instruction;
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [shortcut, setShortcut] = useState("");
  const [recovery, setRecovery] = useState<VoiceRecovery | null>(null);
  const kept = useRef(false);
  kept.current = !!recovery;
  // Set once this panel starts or continues a session. Until then closing it must not touch a kept recording.
  const owned = useRef(false);
  const phaseNow = useRef(phase);
  phaseNow.current = phase;
  const interrupted = useRef<() => void>(() => undefined);
  const id = useRef(""),
    epoch = useRef(0);
  const finishAtLimit = useRef<() => void>(() => undefined);
  const stopping = useRef(-1);
  const recorder = useRef<VoiceRecorder | null>(null);
  if (!recorder.current)
    recorder.current = new VoiceRecorder(
      (ms, activity) => {
        setElapsed(ms);
        setLevel(activity);
      },
      (message) => {
        epoch.current++;
        setError(message);
        setPhase("idle");
        void window.electronAPI.voice.cancel();
      },
      () => finishAtLimit.current(),
    );
  const speech = settings.provider === "groq" ? "Groq" : "OpenAI";
  const busy = phase !== "idle",
    recording = phase === "recording";
  const save = (patch: Partial<VoiceSettings>) =>
    void update({ path: "voice", value: { ...settings, ...patch } });
  useEffect(() => {
    setResult("");
    setError("");
  }, [settings.output, settings.mode, settings.instruction]);
  useEffect(() => {
    void window.electronAPI.voice
      .shortcutStatus()
      .then(setShortcut)
      .catch(() => setShortcut(""));
  }, [settings.shortcut, settings.handsFreeShortcut, settings.enabled]);
  useEffect(() => {
    const generation = epoch;
    // A recording can outlive this drawer, so a key can be fixed in Settings before Retry.
    let mounted = true;
    void window.electronAPI.voice.recovery().then((found) => {
      if (!mounted || !found || phaseNow.current !== "idle") return;
      id.current = found.session;
      setRecovery(found);
    }, () => undefined);
    const suspend = (reason: VoiceSuspendReason) => {
      if (reason === "focus") {
        // Capture ends now and the clip waits here. Work the user already asked for goes on.
        if (phaseNow.current === "recording") interrupted.current();
        else if (phaseNow.current === "arming") {
          epoch.current++;
          recorder.current?.cancel();
          void window.electronAPI.voice.cancel();
          setPhase("idle");
          setNotice("Recording did not start because you switched windows.");
        }
        return;
      }
      const lost = phaseNow.current !== "idle" || kept.current;
      epoch.current++;
      recorder.current?.cancel();
      setPhase("idle");
      setLevel(0);
      setRecovery(null);
      if (lost) setNotice("Recording discarded because Windows was locked or went to sleep.");
    };
    const off = window.electronAPI.voice.onSuspend(suspend);
    const visibility = () => {
      if (document.hidden) suspend("focus");
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      mounted = false;
      off();
      document.removeEventListener("visibilitychange", visibility);
      generation.current++;
      recorder.current?.cancel();
      if (owned.current && !kept.current) void window.electronAPI.voice.cancel();
    };
  }, []);
  useEffect(() => {
    if (!settings.enabled) {
      epoch.current++;
      recorder.current?.cancel();
      setPhase("idle");
      setOriginal("");
      setResult("");
      setRecovery(null);
    }
  }, [settings.enabled]);
  const improve = async (session: string, generation: number) => {
    setPhase("improving");
    setResult("");
    setError("");
    // Writing requests need this window in front. Wait for the user instead of failing.
    if (!document.hasFocus()) await new Promise((resolve) => window.addEventListener("focus", resolve, { once: true }));
    if (generation !== epoch.current) return;
    const answer = await window.electronAPI.voice.improve({
      session,
      mode: settings.mode,
      instruction,
      output: settings.output,
    });
    if (generation !== epoch.current) return;
    if (answer.ok) setResult(answer.text);
    else setError(settings.output === "preserve" ? "Formatting failed. You can copy the original text." : "Translation failed. You can copy the original text.");
    setPhase("idle");
  };
  const start = async () => {
    const generation = ++epoch.current;
    owned.current = true;
    setError("");
    setNotice("");
    setOriginal("");
    setResult("");
    setPhase("arming");
    setElapsed(0);
    try {
      const armed = await window.electronAPI.voice.arm();
      if (generation !== epoch.current) return;
      if (armed.overlay) {
        setPhase("idle");
        setNotice("Use Stop or Cancel in the small recording window. Keep this window in front.");
        return;
      }
      id.current = armed.session;
      finishAtLimit.current = () => {
        if (generation !== epoch.current) return;
        setNotice("The time limit was reached. Your recording is being turned into text.");
        void stop();
      };
      await recorder.current!.start(settings.deviceId);
      if (generation !== epoch.current) {
        recorder.current?.cancel();
        return;
      }
      setPhase("recording");
      interrupted.current = () => {
        if (generation === epoch.current) void stop();
      };
      // Focus can leave while the microphone opens. Main has already ended the grant.
      if (!document.hasFocus()) void stop();
      const available = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (generation === epoch.current) setDevices(available.filter((d) => d.kind === "audioinput"));
    } catch (e) {
      if (generation === epoch.current) {
        recorder.current?.cancel();
        const known = e instanceof Error && voiceStartErrors.find((message) => e.message.includes(message));
        setError(known || microphoneError(e));
        setPhase("idle");
        await window.electronAPI.voice.cancel();
      }
    }
  };
  const stop = async () => {
    const generation = epoch.current;
    if (stopping.current === generation) return;
    stopping.current = generation;
    setPhase("stopping");
    setLevel(0);
    let audio: Uint8Array | null = null;
    try {
      const clip = await recorder.current!.stop();
      audio = clip.audio;
      if (generation !== epoch.current) return;
      setPhase("transcribing");
      const answer = await window.electronAPI.voice.transcribe({
        session: id.current,
        duration: clip.duration,
        audio: Uint8Array.from(clip.audio),
      });
      await accept(answer, generation);
    } catch {
      if (generation === epoch.current) {
        setError(audio ? "The request failed. Check your internet connection before you record again."
          : "Could not finish recording. Check your microphone and try again.");
        if (!audio) void window.electronAPI.voice.cancel();
        setPhase("idle");
      }
    } finally {
      audio?.fill(0);
    }
  };
  /** One path for the first answer and for every retry. */
  const accept = async (answer: VoiceResult, generation: number) => {
    if (generation !== epoch.current) return;
    if (!answer.ok) {
      setRecovery(answer.recovery ?? null);
      if (answer.recovery?.held) setNotice(answer.error);
      else setError(answer.error);
      setPhase("idle");
      return;
    }
    setRecovery(null);
    setOriginal(answer.text);
    setResult(answer.text);
    if (settings.mode !== "original" || settings.output !== "preserve")
      await improve(id.current, generation).catch(() => {
        if (generation !== epoch.current) return;
        setError("Formatting failed. You can copy the original text.");
        setPhase("idle");
      });
    else setPhase("idle");
  };
  const retry = async (confirmCharge: boolean) => {
    const generation = epoch.current;
    const previous = recovery;
    if (!previous || phase !== "idle") return;
    owned.current = true;
    setError("");
    setNotice("");
    setRecovery(null);
    setPhase("transcribing");
    try {
      await accept(await window.electronAPI.voice.retry({ session: previous.session, confirmCharge }), generation);
    } catch {
      const current = await window.electronAPI.voice.recovery().catch(() => null);
      if (generation !== epoch.current) return;
      setRecovery(current);
      setError("The request failed. Try again.");
      setPhase("idle");
    }
  };
  const expire = () => {
    setRecovery(null);
    setNotice("");
    setError("The kept recording expired and was deleted. Record again.");
  };
  const cancel = () => {
    epoch.current++;
    setRecovery(null);
    recorder.current?.cancel();
    void window.electronAPI.voice.cancel();
    setPhase("idle");
    setOriginal("");
    setResult("");
    setLevel(0);
    setError("");
    setNotice("Cancelled. The recording was deleted.");
  };
  const copy = async (which: "original" | "result") => {
    const generation = epoch.current;
    const ok = await window.electronAPI.voice.copy(which).catch(() => false);
    if (generation !== epoch.current) return;
    setNotice(ok ? "Copied." : "The text could not be copied. Try again in a moment.");
  };
  return (
    <div className="space-y-5 pb-8">
      <div className="flex items-center justify-between gap-3">
        <span className="text-body text-fg">Enable voice typing</span>
        <Toggle
          aria-label="Enable voice typing"
          checked={settings.enabled}
          onCheckedChange={(enabled) => save({ enabled })}
          disabled={busy}
        />
      </div>
      <section aria-label="Dictation preferences" className="grid gap-3 rounded-xl border border-line p-4">
        <p className="rounded-lg bg-surface-2 p-3 text-small font-semibold text-fg" aria-live="polite">
          {VOICE_SPOKEN_LABELS[settings.language]} speech → {settings.output === "preserve" ? "Original language" : VOICE_OUTPUT_LABELS[settings.output] + " text"} → {settings.autoInsert ? "Automatic insertion" : "Review"}
        </p>
        <VoiceLanguageFields settings={settings} save={save} disabled={busy} />
        <h3 className="text-small font-medium text-fg">Dictation mode</h3>
        <div className="grid grid-cols-2 gap-2">
          {(["original", "improve"] as const).map(mode => {
            const active = settings.mode === mode;
            return (
              <Button key={mode} size="sm" aria-pressed={active} disabled={busy}
                variant={active ? "primary" : "secondary"} onClick={() => save({mode})}>
                {mode === "original" ? "Fast Dictation" : "Smart Dictation"}
              </Button>
            );
          })}
        </div>
        <p className="text-small text-fg-muted">
          {settings.output !== "preserve"
            ? settings.mode === "original" ? "Fast translates without rewriting. Choose Keep original for transcription alone."
              : `Translation and ${modes[settings.mode]} share one writing request.`
            : settings.mode === "original" ? "Transcription only. No writing AI request."
            : settings.mode === "improve" ? "Your writing AI cleans up speech. If it fails, TypeEase keeps your original words."
            : `${modes[settings.mode]} is active. Choose Fast or Smart to turn off rewriting.`}
        </p>
        <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
          <span className="text-body text-fg">Review Before Insert</span>
          <Toggle aria-label="Review Before Insert" checked={!settings.autoInsert} disabled={busy}
            onCheckedChange={review => save({autoInsert: !review})} />
        </div>
        <p className="text-small text-fg-muted">
          {settings.autoInsert ? "TypeEase types the text at your cursor. Some apps briefly use the clipboard."
            : "You review, edit and copy the text yourself. Turn this off to have it typed at your cursor. Some apps briefly use the clipboard."}
          {" "}Recording from this panel always uses review.
        </p>
      </section>
      <ProcessingRoute voice={settings} />
      <section aria-label="Recording" className="rounded-xl border border-line bg-surface-2 p-4">
        <div role="status" aria-live="polite" className="flex justify-between text-body font-medium text-fg">
          <span>
            {recording
              ? "● Recording"
              : phase === "arming"
                ? "Opening the microphone…"
                : phase === "stopping"
                  ? "Stopping…"
                  : phase === "transcribing"
                    ? "Turning speech into text…"
                    : phase === "improving"
                      ? settings.output === "preserve" ? "Formatting the text…" : "Processing…"
                      : settings.enabled
                        ? "Ready to record"
                        : "Voice typing is off"}
          </span>
          <span className="tabular-nums" aria-hidden={!busy}>
            {Math.floor(elapsed / 60000)}:{String(Math.floor(elapsed / 1000) % 60).padStart(2, "0")}
          </span>
        </div>
        <meter aria-label="Microphone activity" min={0} max={1} value={level} className="voice-level mt-3 h-1.5 w-full" />
        <div className="mt-3 flex flex-wrap gap-2">
          {recording ? (
            <Button onClick={() => void stop()}>Stop and get text</Button>
          ) : (
            <Button
              disabled={!settings.enabled || busy || !!recovery || (settings.mode === "custom" && !instruction.trim())}
              onClick={() => void start()}
            >
              <Mic aria-hidden="true" />
              {original ? "Record again" : "Record"}
            </Button>
          )}
          <Button variant="secondary" onClick={cancel} disabled={!busy && !original}>
            Cancel
          </Button>
        </div>
        <p className="mt-3 text-caption text-fg-subtle">
          Up to {settings.minutes} minutes.
          {settings.minutes > 2 &&
            ` Use the small recording window to stop. ${speech} gets one request per minute, which may cost money.`}{" "}
          Switching windows stops the recording and keeps it for five minutes.
        </p>
      </section>
      {(error || settingsError) && (
        <p role="alert" className="text-small text-danger">
          {error || settingsError}
        </p>
      )}
      {notice && (
        <p role="status" className="text-small text-fg-muted">
          {notice}
        </p>
      )}
      {recovery && (
        <KeptRecording
          key={recovery.session + recovery.uncertain + recovery.waitSeconds}
          recovery={recovery}
          provider={speech}
          onRetry={(confirmCharge) => void retry(confirmCharge)}
          onDiscard={cancel}
          onExpired={expire}
        />
      )}
      {original && (
        <section className="space-y-2">
          <h3 className="text-small font-semibold text-fg">Your words</h3>
          <p
            className="whitespace-pre-wrap break-words rounded-lg border border-line p-3 text-body text-fg"
            dir="auto"
          >
            {original}
          </p>
          <Button variant="secondary" size="sm" onClick={() => void copy("original")}>
            Copy your words
          </Button>
        </section>
      )}
      {result && result !== original && (
        <section className="space-y-2">
          <h3 className="text-small font-semibold text-fg">Formatted text</h3>
          <p
            className="whitespace-pre-wrap break-words rounded-lg border border-line p-3 text-body text-fg"
            dir="auto"
          >
            {result}
          </p>
          <Button size="sm" onClick={() => void copy("result")}>
            Copy formatted text
          </Button>
        </section>
      )}
      {original && (
        <Button
          variant="secondary"
          disabled={busy || (settings.mode === "custom" && !instruction.trim())}
          onClick={() => {
            setError("");
            void improve(id.current, epoch.current).catch(() => {
              setError("The request failed. You can still copy your words.");
              setPhase("idle");
            });
          }}
        >
          Format again with the current settings
        </Button>
      )}
      <fieldset disabled={busy} className="grid gap-4 disabled:opacity-70">
        <Disclosure
          title="Writing style"
          description={modes[settings.mode]}
          open={settings.mode === "custom"}
          className="space-y-4 divide-y-0 p-5"
        >
          <Field label="Smart Formatting">
            <select
              className={control}
              aria-label="Smart Formatting"
              value={settings.mode}
              onChange={(e) => save({ mode: VoiceModeSchema.parse(e.target.value) })}
            >
              {Object.entries(modes).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <span className="text-caption text-fg-subtle">
              Fast keeps the wording. Smart cleans up speech. Neither changes your language choice. Formatting or changing the output
              language sends your transcript to your writing AI and may cost extra.
            </span>
          </Field>
          {settings.mode === "custom" && (
            <Field label="Custom Instructions">
              <textarea
                className={control}
                maxLength={2000}
                rows={3}
                value={instruction}
                onChange={(e) => save({ instruction: e.target.value })}
                placeholder="Describe how the text should be written"
              />
              <span className="text-caption text-fg-subtle">
                Saved on this PC and sent with your text. Do not enter passwords or other secrets.
              </span>
            </Field>
          )}
          <label className="flex items-start gap-2 text-body text-fg">
            <input
              type="checkbox"
              className="mt-1"
              checked={settings.spokenCommands}
              disabled={busy || settings.mode === "original"}
              onChange={(e) => save({ spokenCommands: e.target.checked })}
            />
            <span>
              Spoken formatting commands
              <span className="block text-caption text-fg-subtle">
                Say “new paragraph” or “नई लाइन” to change the layout. Not available with Original Transcript.
              </span>
            </span>
          </label>
        </Disclosure>
        <Disclosure
          title="Recording and transcription"
          description={`${speech} · up to ${settings.minutes} minutes`}
          className="space-y-4 divide-y-0 p-5"
        >
          <Field label="Microphone">
            <select
              className={control}
              value={settings.deviceId}
              onChange={(e) => save({ deviceId: e.target.value })}
            >
              <option value="">System default</option>
              {settings.deviceId && !devices.some((d) => d.deviceId === settings.deviceId) && (
                <option value={settings.deviceId}>Saved microphone (not connected right now)</option>
              )}
              {devices.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Microphone ${i + 1}`}
                </option>
              ))}
            </select>
            <span className="text-caption text-fg-subtle">The full list appears after your first recording.</span>
          </Field>
          <Field label="Longest recording">
            <select
              className={control}
              aria-label="Longest recording"
              value={settings.minutes}
              onChange={(e) => save({ minutes: Number(e.target.value) as VoiceSettings["minutes"] })}
            >
              <option value="2">2 minutes (standard)</option>
              {[5, 10, 15].map((n) => (
                <option key={n} value={n}>
                  {n} minutes (Extended dictation, Beta)
                </option>
              ))}
            </select>
            {settings.minutes > 2 && (
              <span className="text-caption text-fg-subtle">
                When you stop, or after {settings.minutes} minutes, TypeEase AI sends one request for each started minute
                to {speech}. Charges may apply. If a part fails, you can still review the rest. Text and failed audio stay
                in memory for up to five minutes.
              </span>
            )}
          </Field>
          <Field label="Transcription provider">
            <select
              className={control}
              value={settings.provider}
              onChange={(e) =>
                save({
                  provider: e.target.value as VoiceSettings["provider"],
                  model: e.target.value === "groq" ? "whisper-large-v3-turbo" : "gpt-4o-mini-transcribe",
                })
              }
            >
              <option value="openai">OpenAI</option>
              <option value="groq">Groq</option>
            </select>
          </Field>
          <Field label="Transcription model">
            <Input
              aria-label="Transcription model"
              value={settings.model}
              onChange={(e) => {
                const model = e.target.value;
                if (/^[a-zA-Z0-9._/-]+$/.test(model)) save({ model });
              }}
            />
            <span className="text-caption text-fg-subtle">
              Uses the API key you saved for this provider in Settings → AI.
            </span>
          </Field>
        </Disclosure>
      </fieldset>
      <p className="text-caption text-fg-subtle">
        Recordings and voice text are not saved in your history. Copy places the text on the Windows clipboard, and
        you paste it yourself.
      </p>
      <p className="text-caption text-fg-subtle">
        Shortcuts for other apps: Push-to-Talk {combo(settings.shortcut)}, Hands-free{" "}
        {combo(settings.handsFreeShortcut)}. {shortcut.endsWith(".") && shortcut + " "}Change them in Settings → Shortcuts.
      </p>
    </div>
  );
}
