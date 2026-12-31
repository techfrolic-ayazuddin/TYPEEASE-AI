import { useEffect, useRef, useState } from "react";
import type { RecoveryAction, RecoveryView } from "../../shared/recovery";
import { Button } from "../../shared/ui/Button";
import { minutesAndSeconds, useCountdown } from "../../shared/ui/useCountdown";

export function RecoveryControls({ session, view }: { session: string; view: RecoveryView }) {
  const [selection, select] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(false);
  const warning = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirm) warning.current?.focus();
  }, [confirm]);
  const id = { session, revision: view.revision };
  const left = useCountdown(view.expiresAt);
  const eligible = view.gaps.filter((g) => g.eligible);
  // Nothing was transcribed yet: offer the whole recording instead of a list of sections.
  const whole = view.held || (!view.available && view.gaps.length === 1);
  const length = view.gaps.at(-1)?.range.split("–")[1]?.split(".")[0];
  const uncertain =
    view.format || eligible.some((g) => g.unknown && (!selection || String(g.sequence) === selection));
  async function send(action: RecoveryAction) {
    setError(false);
    try {
      if (!(await window.typeEaseVoice.recover?.(action))) setError(true);
    } catch {
      setError(true);
    }
  }
  return (
    <div className="voice-recovery">
      {view.busy ? (
        <Button size="sm" variant="secondary" onClick={() => void send({ ...id, action: "abort" })}>
          Cancel retry
        </Button>
      ) : (
        <>
          {whole && view.gaps.length > 0 && <p>Recording kept ({length}).</p>}
          {!whole && view.gaps.length > 0 && (
            <p>
              {view.gaps.length} missing {view.gaps.length === 1 ? "section" : "sections"}.{" "}
              {view.available && "Copied text shows where they are missing."}{" "}
              {eligible.length < view.gaps.length && "Deleted audio cannot be retried."}
            </p>
          )}
          {(view.format || eligible.length > 0) && (
            <>
              {eligible.length > 0 && !whole && (
                <select
                  aria-label="Sections to retry"
                  value={selection}
                  onChange={(e) => {
                    select(e.target.value);
                    setConfirm(false);
                  }}
                >
                  <option value="">All missing sections ({eligible.length})</option>
                  {view.gaps.map((g) => (
                    <option key={g.sequence} disabled={!g.eligible} value={g.sequence}>
                      {g.range}
                      {!g.eligible ? " · Deleted" : g.unknown ? " · May have been billed" : ""}
                    </option>
                  ))}
                </select>
              )}
              {view.waitSeconds > 0 ? (
                <p role="status">The provider asked you to wait. You can retry in a moment.</p>
              ) : confirm ? (
                <div ref={warning} tabIndex={-1} role="group" aria-label="Confirm retry">
                  <p role="alert">The previous request may have been billed. Retrying may cost extra.</p>
                  <div className="voice-actions">
                    <Button
                      size="sm"
                      onClick={() =>
                        void send(
                          view.format
                            ? { ...id, action: "format", confirmCharge: true }
                            : {
                                ...id,
                                action: "retry",
                                sequence: selection ? Number(selection) : undefined,
                                confirmCharge: true,
                              },
                        )
                      }
                    >
                      Confirm retry
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setConfirm(false)}>
                      Back
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    uncertain
                      ? setConfirm(true)
                      : void send({
                          ...id,
                          action: "retry",
                          sequence: selection ? Number(selection) : undefined,
                          confirmCharge: false,
                        })
                  }
                >
                  {view.format ? (view.translation ? "Retry translation" : "Retry formatting") : view.held ? "Transcribe" : whole ? "Retry transcription" :
                    selection ? "Retry section" : "Retry missing sections"}
                </Button>
              )}
            </>
          )}
        </>
      )}
      <Button size="sm" variant="secondary" onClick={() => void send({ ...id, action: "discard" })}>
        {view.translation ? "Discard" : "Discard recording"}
      </Button>
      {left > 0 && <p className="voice-private" aria-hidden="true">Deleted in {minutesAndSeconds(left)}.</p>}
      {error && <p role="alert">This is not possible right now. Try again.</p>}
    </div>
  );
}
