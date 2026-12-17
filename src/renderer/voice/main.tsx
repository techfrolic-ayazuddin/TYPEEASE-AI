/** Background Voice Typing view and session-bound microphone bridge. */
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Check, CircleAlert, LoaderCircle, Mic, X } from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-devanagari";
import "../main/index.css";
import "./voice.css";
import type { PttAPI, PttEvent, PttState } from "../../shared/voice-ptt";
import { liveCapture } from "../../shared/capture-policy";
import { voicePresentation } from "../../shared/voice-presentation";
import { TranscriptReview } from "./TranscriptReview";
import { Button, IconButton } from "../../shared/ui/Button";
import { VoiceRecorder } from "../main/voice/recorder";
import { smoothVoiceLevel } from "./waveform";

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
  const wave = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let latest: PttState | null = null;
    let disposed = false;
    let generation = 0;
    let started = "";
    let stopped = "";
    let envelope = 0;
    let sampledAt = 0;
    const reportError = (session: string, reason: RecorderError) =>
      void window.typeEaseVoice.report({ type: "error", session, reason });
    const recorder = new VoiceRecorder(
      (elapsed, level) => {
        if (latest?.phase !== "listening") return;
        setSeconds(Math.floor(elapsed / 1000));
        envelope = smoothVoiceLevel(envelope, level, elapsed - sampledAt);
        sampledAt = elapsed;
        wave.current?.style.setProperty("--voice-level", envelope.toFixed(3));
      },
      () => {
        if (latest && ["preparing", "listening", "stopping"].includes(latest.phase)) {
          reportError(latest.session, "recording");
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
      recorder.cancel();
    };
    const accept = (next: PttState) => {
      latest = next;
      setState(next);
      document.documentElement.classList.toggle("reduce-motion", next.reduceMotion);
      if (next.phase === "preparing" && started !== next.session) {
        recorder.cancel();
        started = next.session;
        stopped = "";
        const current = ++generation;
        envelope = 0;
        sampledAt = 0;
        setSeconds(0);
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

  if (!state || state.phase === "idle" || state.phase === "cancelled") return null;
  const { phase, message } = state;
  const { expanded, processing } = voicePresentation(phase);
  const listening = phase === "listening";
  const remaining = liveCapture.durationMs / 1000 - seconds;
  const controls = state.handsFree && (phase === "preparing" || listening);
  const StatusIcon = phase === "completed" ? Check : phase === "error" ? CircleAlert : processing ? LoaderCircle : Mic;
  return (
    <main
      className="voice-pill"
      data-phase={phase}
      data-expanded={expanded}
      data-controls={controls}
      aria-label="TypeEase Voice Typing"
      onKeyDown={(event) => {
        if ((expanded || controls) && event.key === "Escape" && !event.repeat) {
          event.preventDefault();
          void window.typeEaseVoice.cancel(state.session);
        }
      }}
    >
      <div className="voice-symbol" aria-hidden="true">
        <StatusIcon size={16} className={processing ? "voice-spinner" : undefined} />
      </div>
      <div className="voice-status" role="status">
        <span>{listening && remaining <= 10 ? (remaining ? `Listening · ${remaining}s left` : "Stopping…") : listening ? (controls ? "Listening · Hands-free" : "Listening") : message}</span>
      </div>
      {listening && (
        <>
          {!controls && <div className="voice-wave" ref={wave} aria-hidden="true">
            <i /><i /><i /><i /><i /><i /><i />
          </div>}
          <time className="voice-timer" aria-label="Recording duration">
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </time>
        </>
      )}
      {controls && (
        <div className="voice-termination">
          <span id="voice-actions-help">
            Stop sends audio for transcription. Cancel discards it. Esc cancels and also goes to your editor.
          </span>
          <Button type="button" size="sm" aria-describedby="voice-actions-help" disabled={!listening}
            onClick={() => void window.typeEaseVoice.stop(state.session)}>Stop</Button>
          <Button type="button" size="sm" variant="secondary" aria-describedby="voice-actions-help"
            onClick={() => void window.typeEaseVoice.cancel(state.session)}>Cancel</Button>
        </div>
      )}
      {expanded && (
        <>
          {phase === "review" && (
            <TranscriptReview key={state.session} session={state.session} processed={state.processed} />
          )}
          <IconButton
            className="voice-close"
            label="Close Voice Typing"
            size="icon-sm"
            onClick={() => void window.typeEaseVoice.cancel(state.session)}
          >
            <X aria-hidden="true" />
          </IconButton>
        </>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<VoiceIndicator />);
