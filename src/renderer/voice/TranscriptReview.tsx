import { RecoveryControls } from "./RecoveryControls";
import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { PttState, ReviewText } from "../../shared/voice-ptt";
import { Button } from "../../shared/ui/Button";

/** Mount once per completed session. Only explicit disclosure brings text across IPC. */
export function TranscriptReview({ session, processed, recovery }: Pick<PttState, "session" | "processed" | "recovery">) {
  const [text, setText] = useState<ReviewText | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const epoch = useRef(0);
  useEffect(() => {
    const invalidate = () => { epoch.current++; };
    const conceal = () => {
      invalidate();
      setText(null);
      setEditing(false);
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
    if (text) { setEditing(false); return setText(null); }
    const value = await window.typeEaseVoice.reveal(session).catch(() => null);
    if (ticket !== epoch.current) return;
    if (value) setText(value);
    else setError("The text is no longer available. Close this window.");
  }

  const copy = (original: boolean) => {
    void window.typeEaseVoice.copy(session, original).then(ok=>{if(!ok)setError("Copy failed. Try again in a moment.");else if(recovery)setError("Copied.")}).catch(() => setError("Copy failed. Try again in a moment."));
  };
  const warning = "Copies the text to the Windows clipboard, which other apps can read";
  const translated = processed === "Converted text" || recovery?.translation;
  const ToggleIcon = text ? EyeOff : Eye;
  return (
    <section className="voice-review" aria-label="Transcript review">
      {(!recovery || (recovery.available && !recovery.busy)) && <div className="voice-actions">
        <Button size="sm" variant="secondary" aria-expanded={!!text} onClick={() => void toggle()}>
          <ToggleIcon aria-hidden="true" />{text ? "Hide" : "Show"} text
        </Button>
        {editing ? <Button size="sm" variant="secondary" onClick={() => setEditing(false)}>Discard edits</Button> : <>
        <Button size="sm" variant={processed ? "secondary" : "primary"} title={warning} onClick={() => copy(true)}>
          {recovery?.gaps.length ? "Copy with gaps":translated ? "Copy original" : "Copy your words"}
        </Button>
        {processed && <Button size="sm" title={warning} onClick={() => copy(false)}>{translated ? "Copy translation" : "Copy formatted text"}</Button>}
        </>}
      </div>}
      {error && <p role="status">{error}</p>}
      {(!recovery || (recovery.available && !recovery.busy)) && (text ? (
        <div className="voice-text" tabIndex={0} role="region" aria-label="Review text">
          {editing ? <>
            <textarea aria-label="Edit transcript" autoFocus dir="auto" spellCheck={false}
              defaultValue={processed ? text.result : text.original} data-selectable />
            <p>Ctrl+A then Ctrl+C to copy edits. Leaving or hiding this window discards edits.</p>
          </> : <>
          {!recovery && <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            {processed ? "Edit formatted text" : "Edit text"}
          </Button>}
          <strong>Your words</strong>
          <p dir="auto" data-selectable>{text.original}</p>
          {processed && <><strong>{processed}</strong><p dir="auto" data-selectable>{text.result}</p></>}
          </>}
        </div>
      ) : translated ? <details className="voice-private">
        <summary>Privacy and recovery</summary>
        <p>Text hides when you leave. Copy only to a trusted clipboard. To change providers, open Settings → AI and start a new recording. Recovery can’t reuse the old cursor.</p>
      </details> : <p className="voice-private">Your text is hidden. It hides again when you leave this window.</p>)}
      {recovery && <RecoveryControls session={session} view={recovery}/>}
    </section>
  );
}
