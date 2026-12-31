/** Background Voice Typing view and session-bound microphone bridge. */
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Check, CircleAlert, LoaderCircle, LockKeyhole, Mic, X } from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-devanagari";
import "../main/index.css";
import "./voice.css";
import type { PttAPI, PttEvent, PttState } from "../../shared/voice-ptt";
import { ExtendedRecorder } from "./extended-recorder";
import { voicePresentation } from "../../shared/voice-presentation";
import { TranscriptReview } from "./TranscriptReview";
import { Button, IconButton } from "../../shared/ui/Button";
import { MICROPHONE_ENDED, MICROPHONE_MUTED, VoiceRecorder } from "../main/voice/recorder";
import { recordingClock, smoothVoiceLevel } from "./waveform";

declare global {
  interface Window {
    typeEaseVoice: PttAPI;
  }
}

type RecorderError = Extract<PttEvent, { type: "error" }>["reason"];

function playReleaseTone() {
  // An optional confirmation sound must never block delivery of recorded audio.
  try {
    const context = new AudioContext();
    try {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      gain.gain.value = 0.035;
      oscillator.frequency.value = 660;
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.onended = () => void context.close().catch(() => undefined);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.07);
    } catch {
      void context.close().catch(() => undefined);
    }
  } catch {
    // An output device can be unavailable even when microphone capture works.
  }
}

export function VoiceIndicator() {
  const [state, setState] = useState<PttState | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [quiet, setQuiet] = useState(false);
  const wave = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let latest: PttState | null = null;
    let disposed = false;
    let generation = 0;
    let started = "";
    let stopped = "";
    let envelope = 0;
    let sampledAt = 0;
    let lastSignal = 0;
    let lastSecond = 0;
    const bars = Array<number>(9).fill(0);
    const reportError = (session: string, reason: RecorderError) =>
      void window.typeEaseVoice.report({ type: "error", session, reason });
    let extended: ExtendedRecorder | undefined;
    let paint: number | undefined;
    const tick = (elapsed:number, level:number) => {
        if (latest?.phase !== "listening") return;
        if (level > 0.01) lastSignal = elapsed;
        const second = Math.floor(elapsed / 1000);
        if (second !== lastSecond) {
          lastSecond = second;
          setSeconds(second);
          setQuiet(elapsed - lastSignal >= 4000);
        }
        if (document.hidden || !wave.current) return;
        envelope = smoothVoiceLevel(envelope, level, elapsed - sampledAt);
        sampledAt = elapsed;
        bars.shift();
        bars.push(envelope);
        if (paint !== undefined) return;
        paint = requestAnimationFrame(() => {
          paint = undefined;
          const meter = wave.current;
          if (!meter || latest?.phase !== "listening") return;
          bars.forEach((value, index) => {
            const bar = meter.children[index] as HTMLElement;
            const height = Math.round(3 + 15 * value) + "px";
            if (bar.style.height !== height) bar.style.height = height;
          });
        });
      };
    const recorder = new VoiceRecorder(tick,
      (message) => {
        if (latest && ["preparing", "listening", "stopping"].includes(latest.phase)) {
          reportError(latest.session, message === MICROPHONE_MUTED ? "muted" :
            message === MICROPHONE_ENDED ? "ended" : "recording");
        }
      },
      (reason) => {
        if (latest?.phase === "listening") {
          const session = latest.session;
          void window.typeEaseVoice.report({ type: "limit", session, reason }).catch(() => {
            if (latest?.session === session) recorder.cancel();
          });
        } else if (latest?.phase !== "stopping") recorder.cancel();
      },
      () => {
        if (started) void window.typeEaseVoice.report({ type: "tracks-ended", session: started }).catch(() => undefined);
      },
    );
    const invalidate = () => {
      generation++;
      if (paint !== undefined) cancelAnimationFrame(paint);
      paint = undefined;
      extended?.cancel();
      extended = undefined;
      recorder.cancel();
    };
    const accept = (next: PttState) => {
      latest = next;
      setState(next);
      document.documentElement.classList.toggle("reduce-motion", next.reduceMotion);
      if (next.phase === "preparing" && started !== next.session) {
        invalidate();
        started = next.session;
        stopped = "";
        const current = ++generation;
        envelope = 0;
        sampledAt = 0;
        bars.fill(0);
        lastSignal = lastSecond = 0;
        setQuiet(false);
        setSeconds(0);
        if ((next.minutes ?? 2) > 2) {
          extended = new ExtendedRecorder(next, window.typeEaseVoice.report, tick);
          void extended.start();
          return;
        }
        void recorder
          .start(next.deviceId, async () => {
            if (current !== generation) return false;
            const allowed = await window.typeEaseVoice.report({ type: "stream-ready", session: next.session });
            return current === generation && allowed === true;
          })
          .then(async () => {
            if (current !== generation) return;
            const accepted = await window.typeEaseVoice.report({ type: "listening", session: next.session });
            if (current === generation && !accepted) invalidate();
          })
          .catch((error) => {
            if (current === generation) {
              invalidate();
              const denied = error instanceof Error && ["NotAllowedError", "SecurityError"].includes(error.name);
              reportError(next.session, denied ? "permission" : "device");
            }
          });
      } else if (next.phase === "stopping" && stopped !== next.session) {
        stopped = next.session;
        const current = generation;
        if (extended) {
          extended.stop();
          if (next.feedbackSound) playReleaseTone();
          return;
        }
        void recorder
          .stop()
          .then(async (audio) => {
            try {
              if (current !== generation) return;
              if (next.feedbackSound) playReleaseTone();
              await window.typeEaseVoice.report({
                type: "audio",
                session: next.session,
                audio: audio.audio,
                duration: audio.duration,
              });
            } finally {
              audio.audio.fill(0);
            }
          })
          .catch((error) => {
            if (current === generation)
              reportError(next.session, error instanceof Error && error.message.startsWith("No speech") ? "empty" : "recording");
          });
      } else if (!["preparing", "listening", "stopping"].includes(next.phase)) {
        invalidate();
      }
    };
    const unsubscribe = window.typeEaseVoice.onState(accept);
    void window.typeEaseVoice.state().then((next) => {
      if (!disposed && !latest) accept(next);
    });
    window.addEventListener("pagehide", invalidate);
    return () => {
      disposed = true;
      unsubscribe();
      invalidate();
      window.removeEventListener("pagehide", invalidate);
    };
  }, []);

  const card = useRef<HTMLElement>(null);
  const failed = state?.phase === "error" ? state.session + state.message : "";
  useEffect(() => {
    if (!failed) return;
    // Long enough to read twice. A pointer or keyboard focus on the card keeps it open.
    const timer = setInterval(() => {
      if (card.current?.matches(":hover, :focus-within")) return;
      clearInterval(timer);
      void window.typeEaseVoice.cancel(failed.slice(0, 36));
    }, 12_000);
    return () => clearInterval(timer);
  }, [failed]);

  if (!state || state.phase === "idle" || (state.phase === "cancelled" && !state.cancelledByUser)) return null;
  const { phase, message } = state;
  const { expanded, processing } = voicePresentation(phase);
  const listening = phase === "listening";
  const remaining = Math.max(0, (state.minutes ?? 2) * 60 - seconds);
  const controls = listening || ["preparing", "transcribing", "improving"].includes(phase);
  const mode = state.manual ? "Recording" : state.locked ? "Locked" : state.handsFree ? "Hands-free" : "Listening";
  const label = phase === "cancelled" ? "Cancelled" : phase === "preparing" ? "Preparing…" :
    listening ? mode : message;
  const StatusIcon = phase === "completed" ? Check : phase === "cancelled" ? X :
    phase === "error" ? CircleAlert : processing ? LoaderCircle : state.locked ? LockKeyhole : Mic;
  return (
    <main
      ref={card}
      className="voice-pill"
      data-phase={phase}
      data-expanded={expanded}
      data-locked={state.locked}
      aria-label="TypeEase Voice Typing"
      onKeyDown={(event) => {
        if ((expanded || controls) && event.key === "Escape" && !event.repeat) {
          event.preventDefault();
          if(state.recovery){
            if(state.recovery.busy)void window.typeEaseVoice.recover?.({session:state.session,revision:state.recovery.revision,action:"abort"});
            else window.dispatchEvent(new Event("conceal-transcript"));
            return;
          }
          void window.typeEaseVoice.cancel(state.session);
        }
      }}
    >
      <div className="voice-symbol" aria-hidden="true">
        <StatusIcon key={phase} size={17} className={processing ? "voice-spinner" : undefined} />
      </div>
      <div className="voice-status">
        <span role="status" aria-atomic="true">{label}
          {listening && <span className="sr-only">{state.handsFree ? " Recording hands-free." : " Release to finish."}
            {remaining <= 10 ? " Recording limit approaching." : quiet ? " Very quiet." : ""}</span>}
        </span>
        {listening && (
          <div className="voice-meter" aria-hidden="true">
            <time className="voice-timer">{recordingClock(seconds)}{(state.minutes ?? 2) > 2 && " / " + state.minutes + ":00"}</time>
            <div className="voice-wave" ref={wave} hidden={remaining <= 10 || quiet}>
              {Array.from({ length: 9 }, (_, index) => <i key={index} />)}
            </div>
            {remaining <= 10 ? <strong>{remaining}s left</strong> : quiet ? "Very quiet" : null}
          </div>
        )}
      </div>
      {listening && (state.handsFree ?
        <Button key="stop" type="button" size="sm" title="Stop and get the text"
          onClick={event => { if (event.detail < 2) void window.typeEaseVoice.stop(state.session); }}>Stop</Button> :
        <Button key="lock" type="button" size="sm" variant="secondary"
          title="Keep recording after you release the keys"
          onClick={() => void window.typeEaseVoice.lock(state.session)}><LockKeyhole aria-hidden="true" />Lock</Button>)}
      {controls && <IconButton label={phase === "improving" ? "Stop processing and keep your words" : "Cancel recording"}
        size="icon-sm" onClick={() => void window.typeEaseVoice.cancel(state.session)}>
        <X aria-hidden="true" />
      </IconButton>}
      {expanded && (
        <>
          {phase === "review" && (
            <TranscriptReview key={state.session+"-"+state.recovery?.revision} recovery={state.recovery} session={state.session} processed={state.processed} />
          )}
          {!state.recovery && <IconButton
            className="voice-close"
            label="Close voice typing"
            size="icon-sm"
            onClick={() => void window.typeEaseVoice.cancel(state.session)}
          >
            <X aria-hidden="true" />
          </IconButton>}
        </>
      )}
    </main>
  );
}
// A refreshed entry can run again while the original root still owns the
// recorder and IPC subscription. Keep one owner for the document's lifetime.
const host = document.getElementById("root")!;
if (!host.hasAttribute("data-voice-mounted")) {
  host.setAttribute("data-voice-mounted", "");
  createRoot(host).render(<VoiceIndicator />);
}
