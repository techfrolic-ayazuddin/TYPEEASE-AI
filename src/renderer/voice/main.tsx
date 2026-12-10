/** Background Voice Typing view and session-bound microphone bridge. */
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Check, CircleAlert, Copy, LoaderCircle, Mic, X } from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-devanagari";
import "../main/index.css";
import "./voice.css";
import type { PttAPI, PttEvent, PttState } from "../../shared/voice-ptt";
import { voicePresentation } from "../../shared/voice-presentation";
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
        started = next.session;
        stopped = "";
        const current = ++generation;
        envelope = 0;
        sampledAt = 0;
        setSeconds(0);
        void recorder
          .start(next.deviceId)
          .then(() => {
            if (current !== generation) return;
            return window.typeEaseVoice.report({ type: "listening", session: next.session });
          })
          .catch((error) => {
            if (current === generation) {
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
          .catch(() => {
            if (current === generation) reportError(next.session, "empty");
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
  const { phase, message, text } = state;
  const { expanded, processing } = voicePresentation(phase);
  const listening = phase === "listening";
  const StatusIcon = phase === "completed" ? Check : phase === "error" ? CircleAlert : processing ? LoaderCircle : Mic;
  return (
    <main
      className="voice-pill"
      data-phase={phase}
      data-expanded={expanded}
      aria-label="TypeEase Voice Typing"
      onKeyDown={(event) => {
        if (expanded && event.key === "Escape" && !event.repeat) {
          event.preventDefault();
          void window.typeEaseVoice.cancel();
        }
      }}
    >
      <div className="voice-symbol" aria-hidden="true">
        <StatusIcon size={16} className={processing ? "voice-spinner" : undefined} />
      </div>
      <div className="voice-status" role="status">
        <span>{listening ? "Listening" : message}</span>
      </div>
      {listening && (
        <>
          <div className="voice-wave" ref={wave} aria-hidden="true">
            <i /><i /><i /><i /><i /><i /><i />
          </div>
          <time className="voice-timer" aria-label="Recording duration">
            {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </time>
        </>
      )}
      {expanded && (
        <>
          {text && (
            <Button className="voice-copy" size="sm" onClick={() => void window.typeEaseVoice.copy()}>
              <Copy aria-hidden="true" />
              Copy
            </Button>
          )}
          <IconButton
            className="voice-close"
            label="Close Voice Typing"
            size="icon-sm"
            onClick={() => void window.typeEaseVoice.cancel()}
          >
            <X aria-hidden="true" />
          </IconButton>
        </>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<VoiceIndicator />);
