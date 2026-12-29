import { RecoveryControls } from "./RecoveryControls";
import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { PttState, ReviewText } from "../../shared/voice-ptt";
import { Button } from "../../shared/ui/Button";

/** Mount once per completed session. Only explicit disclosure brings text across IPC. */
export function TranscriptReview({ session, processed, recovery }: Pick<PttState, "session" | "processed" | "recovery">) {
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
    window.addEventListener("conceal-transcript", conceal);
    window.addEventListener("pagehide", conceal);
    document.addEventListener("visibilitychange", conceal);
    return () => {
      invalidate();
      window.removeEventListener("blur", conceal);
    window.removeEventListener("conceal-transcript", conceal);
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
    else setError("The text is no longer available. Close this window.");
  }

  const copy = (original: boolean) => {
    void window.typeEaseVoice.copy(session, original).then(ok=>{if(!ok)setError("Copy failed. Try again in a moment.");else if(recovery)setError("Copied.")}).catch(() => setError("Copy failed. Try again in a moment."));
  };
  const warning = "Copies the text to the Windows clipboard, which other apps can read";
  const ToggleIcon = text ? EyeOff : Eye;
  return (
    <section className="voice-review" aria-label="Transcript review">
      {(!recovery || (recovery.available && !recovery.busy)) && <div className="voice-actions">
        <Button size="sm" variant="secondary" aria-expanded={!!text} onClick={() => void toggle()}>
          <ToggleIcon aria-hidden="true" />{text ? "Hide" : "Show"} text
        </Button>
        <Button size="sm" variant={processed ? "secondary" : "primary"} title={warning} onClick={() => copy(true)}>
          {recovery?.gaps.length ? "Copy with gaps":"Copy your words"}
        </Button>
        {processed && <Button size="sm" title={warning} onClick={() => copy(false)}>Copy formatted text</Button>}
      </div>}
      {error && <p role="status">{error}</p>}
      {(!recovery || (recovery.available && !recovery.busy)) && (text ? (
        <div className="voice-text" tabIndex={0} role="region" aria-label="Review text">
          <strong>Your words</strong>
          <p dir="auto" data-selectable>{text.original}</p>
          {processed && <><strong>{processed}</strong><p dir="auto" data-selectable>{text.result}</p></>}
        </div>
      ) : <p className="voice-private">Your text is hidden. It hides again when you leave this window.</p>)}
      {recovery && <RecoveryControls session={session} view={recovery}/>}
    </section>
  );
}
