import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { PttState, ReviewText } from "../../shared/voice-ptt";
import { Button } from "../../shared/ui/Button";

/** Mount once per completed session. Only explicit disclosure brings text across IPC. */
export function TranscriptReview({ session, processed }: Pick<PttState, "session" | "processed">) {
  const [text, setText] = useState<ReviewText | null>(null);
  const [error, setError] = useState("");
  const epoch = useRef(0);
  useEffect(() => {
    const invalidate = () => { epoch.current++; };
    const conceal = () => {
      invalidate();
      setText(null);
      setError("");
    };
    window.addEventListener("blur", conceal);
    window.addEventListener("pagehide", conceal);
    document.addEventListener("visibilitychange", conceal);
    return () => {
      invalidate();
      window.removeEventListener("blur", conceal);
      window.removeEventListener("pagehide", conceal);
      document.removeEventListener("visibilitychange", conceal);
    };
  }, []);

  async function toggle() {
    const ticket = ++epoch.current;
    setError("");
    if (text) return setText(null);
    const value = await window.typeEaseVoice.reveal(session).catch(() => null);
    if (ticket !== epoch.current) return;
    if (value) setText(value);
    else setError("Review unavailable. Close this window.");
  }

  const copy = (original: boolean) => {
    void window.typeEaseVoice.copy(session, original).catch(() => setError("Copy unavailable. Check the clipboard."));
  };
  const warning = "Copy to the Windows clipboard, where other apps may retain text";
  const ToggleIcon = text ? EyeOff : Eye;
  return (
    <section className="voice-review" aria-label="Transcript review">
      <div className="voice-actions">
        <Button size="sm" variant="secondary" aria-expanded={!!text} onClick={() => void toggle()}>
          <ToggleIcon aria-hidden="true" />{text ? "Hide" : "Reveal"} transcript
        </Button>
        <Button size="sm" variant={processed ? "secondary" : "primary"} title={warning} onClick={() => copy(true)}>
          Copy original
        </Button>
        {processed && <Button size="sm" title={warning} onClick={() => copy(false)}>Copy result</Button>}
      </div>
      {error && <p role="status">{error}</p>}
      {text ? (
        <div className="voice-text" tabIndex={0} role="region" aria-label="Review text">
          <strong>Original transcript</strong>
          <p dir="auto" data-selectable>{text.original}</p>
          {processed && <><strong>{processed}</strong><p dir="auto" data-selectable>{text.result}</p></>}
        </div>
      ) : <p className="voice-private">Transcript hidden. Revealed text hides when you leave this window.</p>}
    </section>
  );
}
