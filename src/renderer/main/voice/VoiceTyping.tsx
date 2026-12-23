import { ProcessingRoute } from "./ProcessingRoute";
import { VoiceLanguageFields } from "./VoiceLanguageFields";
/** Voice workspace: explicit consent and recording, separate original and optional writing review. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Mic } from "lucide-react";
import { Drawer } from "../../../shared/ui/Drawer";
import { Button } from "../../../shared/ui/Button";
import { Input } from "../../../shared/ui/Input";
import { Toggle } from "../../../shared/ui/Toggle";
import { useSettingsStore } from "../stores/settingsStore";
import { VoiceModeSchema, type VoiceSettings } from "../../../shared/voice";
import { microphoneError, VoiceRecorder } from "./recorder";

const modes = {
  original: "Original Transcript",
  improve: "Smart Clean",
  professional: "Professional",
  friendly: "Friendly",
  concise: "Concise",
  custom: "Custom Instructions",
};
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
  const [open, setOpen] = useState(false);
  useEffect(() => window.electronAPI.voice.onOpen(() => setOpen(true)), []);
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
        description="Record your voice, then review and copy the transcript."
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
      .catch(() => setShortcut("Unavailable"));
  }, [settings.shortcut, settings.handsFreeShortcut, settings.enabled]);
  useEffect(() => {
    const generation = epoch;
    const suspend = () => {
      epoch.current++;
      recorder.current?.cancel();
      setPhase("idle");
      setLevel(0);
      setNotice(
        "Recording or processing stopped because the window lost focus. Available review text is kept.",
      );
    };
    const off = window.electronAPI.voice.onSuspend(suspend);
    const visibility = () => {
      if (document.hidden) suspend();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      off();
      document.removeEventListener("visibilitychange", visibility);
      generation.current++;
      recorder.current?.cancel();
      void window.electronAPI.voice.cancel();
    };
  }, []);
  useEffect(() => {
    if (!settings.enabled) {
      epoch.current++;
      recorder.current?.cancel();
      setPhase("idle");
      setOriginal("");
      setResult("");
    }
  }, [settings.enabled]);
  const improve = async (session: string, generation: number) => {
    setPhase("improving");
    setResult("");
    setError("");
    const answer = await window.electronAPI.voice.improve({
      session,
      mode: settings.mode,
      instruction,
      output: settings.output,
    });
    if (generation !== epoch.current) return;
    if (answer.ok) setResult(answer.text);
    else setError(settings.output === "preserve" ? "Writing improvement failed. You can copy the original." : "Conversion failed. You can copy the original.");
    setPhase("idle");
  };
  const start = async () => {
    const generation = ++epoch.current;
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
        setNotice("Use Stop or Cancel in the recording overlay. Keep this window focused.");
        return;
      }
      id.current = armed.session;
      finishAtLimit.current = () => {
        if (generation !== epoch.current) return;
        setNotice("Recording limit reached. Processing the captured clip.");
        void stop();
      };
      await recorder.current!.start(settings.deviceId);
      if (generation !== epoch.current) {
        recorder.current?.cancel();
        return;
      }
      setPhase("recording");
      const available = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (generation === epoch.current) setDevices(available.filter((d) => d.kind === "audioinput"));
    } catch (e) {
      if (generation === epoch.current) {
        recorder.current?.cancel();
        setError(e instanceof Error && e.message.includes("Finish the active recording first.")
          ? "Finish the active recording first."
          : microphoneError(e));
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
      if (generation !== epoch.current) return;
      if (!answer.ok) {
        setError(answer.error);
        setPhase("idle");
        return;
      }
      setOriginal(answer.text);
      setResult(answer.text);
      if (settings.mode !== "original" || settings.output !== "preserve")
        await improve(id.current, generation).catch(() => {
          if (generation !== epoch.current) return;
          setError("Processing failed. You can copy the original.");
          setPhase("idle");
        });
      else setPhase("idle");
    } catch {
      if (generation === epoch.current) {
        setError(audio ? "Voice request failed. Check your connection before recording again."
          : "Could not finish recording. Check your microphone and try again.");
        if (!audio) void window.electronAPI.voice.cancel();
        setPhase("idle");
      }
    } finally {
      audio?.fill(0);
    }
  };
  const cancel = () => {
    epoch.current++;
    recorder.current?.cancel();
    void window.electronAPI.voice.cancel();
    setPhase("idle");
    setOriginal("");
    setResult("");
    setLevel(0);
    setError("");
    setNotice("Voice session cancelled. Audio discarded.");
  };
  const copy = async (which: "original" | "result") => {
    const generation = epoch.current;
    const ok = await window.electronAPI.voice.copy(which).catch(() => false);
    if (generation !== epoch.current) return;
    setNotice(ok ? "Copied." : "Copy failed. Check the clipboard before trying again.");
  };
  return (
    <div className="space-y-5 pb-8">
      <p className="text-small text-fg-subtle">
        Stop sends your recording for transcription. Voice clips and transcripts stay out of writing history.
        Copy puts text on the Windows clipboard.
      </p>
      <ProcessingRoute voice={settings} />
      <div className="flex items-center justify-between gap-3">
        <span className="text-body text-fg">Enable voice typing</span>
        <Toggle
          aria-label="Enable voice typing"
          checked={settings.enabled}
          onCheckedChange={(enabled) => save({ enabled })}
          disabled={busy}
        />
      </div>
      <fieldset disabled={busy} className="grid gap-4 disabled:opacity-70">
        <Field label="Extended dictation (Beta)">
          <select className={control} aria-label="Maximum recording time" value={settings.minutes}
            onChange={e => save({minutes:Number(e.target.value) as VoiceSettings["minutes"]})}>
            <option value="2">2 minutes (standard)</option>
            {[5,10,15].map(n=><option key={n} value={n}>{n} minutes</option>)}
          </select>
          <span className="text-small text-fg-muted">
            Record for up to 15 minutes. Longer recordings are processed in smaller sections so you can recover available text if transcription fails.
            {settings.minutes > 2 && <> At Stop or {settings.minutes} minutes, TypeEase sends one request per minute or partial minute to {settings.provider === "groq" ? "Groq" : "OpenAI"}. Charges may apply. Partial or retried results require review. Text and failed audio stay in memory for up to five minutes after processing.</>}
          </span>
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
        </Field>
        <p className="text-caption text-fg-subtle">
          Uses the key saved for this provider in Settings → AI. Writing models are configured separately.
        </p>
        <Field label="Microphone">
          <select
            className={control}
            value={settings.deviceId}
            onChange={(e) => save({ deviceId: e.target.value })}
          >
            <option value="">System default</option>
            {settings.deviceId && !devices.some((d) => d.deviceId === settings.deviceId) && (
              <option value={settings.deviceId}>Saved device (connect or choose default)</option>
            )}
            {devices.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label || `Microphone ${i + 1}`}
              </option>
            ))}
          </select>
        </Field>
        <p className="text-caption text-fg-subtle">
          Device names become available after your first explicit microphone permission.
        </p>
        <VoiceLanguageFields settings={settings} save={save} disabled={busy} />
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
        </Field>
        <p className="text-small text-fg-muted">
          Original Transcript with Keep Original skips writing AI. Smart Clean adds punctuation
          and removes hesitation. Formatting or language conversion can add one paid writing request.
        </p>
        <label className="flex items-center gap-2 text-body text-fg">
          <input type="checkbox" checked={settings.spokenCommands} disabled={busy || settings.mode === "original"}
            onChange={(e) => save({ spokenCommands: e.target.checked })} />
          Spoken formatting commands
        </label>
        <p className="text-caption text-fg-subtle">
          In formatted modes, say “new paragraph” or “नई लाइन” to change the layout. Commands only edit text.
        </p>
        {settings.mode === "custom" && (
          <Field label="Custom Instructions">
            <textarea
              className={control}
              maxLength={2000}
              rows={3}
              value={instruction}
              onChange={(e) => save({ instruction: e.target.value })}
              placeholder="Describe how to improve this transcript"
            />
            <span className="text-small text-fg-muted">Saved in local settings. Sent with the transcript for custom writing. Keep secrets out.</span>
          </Field>
        )}
      </fieldset>
      <div
        role="status"
        aria-live="polite"
        className="rounded-lg border border-line bg-surface-2 p-4 text-body text-fg"
      >
        <div className="flex justify-between">
          <span>
            {recording
              ? "● Microphone recording"
              : phase === "arming"
                ? "Requesting microphone…"
                : phase === "stopping" ? "Stopping…" : phase === "transcribing"
                  ? "Transcribing…"
                  : phase === "improving"
                    ? "Improving transcript…"
                    : "Ready to record"}
          </span>
          <span className="tabular-nums">
            {Math.floor(elapsed / 60000)}:{String(Math.floor(elapsed / 1000) % 60).padStart(2, "0")}
          </span>
        </div>
        <meter aria-label="Microphone activity" min={0} max={1} value={level} className="mt-3 h-2 w-full" />
        <p className="mt-2 text-caption text-fg-subtle">
          {settings.minutes > 2 ? "Use the overlay to stop extended recording." : "Maximum 2 minutes / 8 MB."} Losing window focus stops recording and processing.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {recording ? (
          <Button onClick={() => void stop()}>Stop & transcribe</Button>
        ) : (
          <Button
            disabled={!settings.enabled || busy || (settings.mode === "custom" && !instruction.trim())}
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
      {original && (
        <section className="space-y-2">
          <h3 className="text-small font-semibold text-fg">Original transcript</h3>
          <p
            className="whitespace-pre-wrap break-words rounded-lg border border-line p-3 text-body text-fg"
            dir="auto"
          >
            {original}
          </p>
          <Button variant="secondary" size="sm" onClick={() => void copy("original")}>
            Copy original
          </Button>
        </section>
      )}
      {result && result !== original && (
        <section className="space-y-2">
          <h3 className="text-small font-semibold text-fg">Writing result</h3>
          <p
            className="whitespace-pre-wrap break-words rounded-lg border border-line p-3 text-body text-fg"
            dir="auto"
          >
            {result}
          </p>
          <Button size="sm" onClick={() => void copy("result")}>
            Copy result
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
              setError("Writing request failed. Your original transcript is available.");
              setPhase("idle");
            });
          }}
        >
          Apply language / writing settings again
        </Button>
      )}
      <p className="text-caption text-fg-subtle">
        In this window, use Copy and paste the result into your chosen app yourself.
      </p>
      <p className="text-caption text-fg-subtle">
        Push-to-Talk {settings.shortcut || "off"} · Hands-free {settings.handsFreeShortcut || "off"} · {shortcut}.
        Change either in Settings → Shortcuts. Hold and release for Push-to-Talk. Press Hands-free once to record and again to transcribe.
      </p>
    </div>
  );
}
