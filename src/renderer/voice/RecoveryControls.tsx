import { useEffect, useRef, useState } from "react";
import type { RecoveryAction, RecoveryView } from "../../shared/recovery";
import { Button } from "../../shared/ui/Button";

export function RecoveryControls({ session, view }: { session: string; view: RecoveryView }) {
  const [selection, select] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(false);
  const warning = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirm) warning.current?.focus();
  }, [confirm]);
  const id = { session, revision: view.revision };
  const eligible = view.gaps.filter((g) => g.eligible);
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
          {view.gaps.length > 0 && (
            <p>
              {view.gaps.length} missing {view.gaps.length === 1 ? "section" : "sections"}.{" "}
              {view.available && "Copy includes gap markers."}{" "}
              {eligible.length < view.gaps.length && "Unavailable audio cannot be retried."}
            </p>
          )}
          {(view.format || eligible.length > 0) && (
            <>
              {eligible.length > 0 && (
                <select
                  aria-label="Sections to retry"
                  value={selection}
                  onChange={(e) => {
                    select(e.target.value);
                    setConfirm(false);
                  }}
                >
                  <option value="">All eligible sections ({eligible.length})</option>
                  {view.gaps.map((g) => (
                    <option key={g.sequence} disabled={!g.eligible} value={g.sequence}>
                      {g.range}
                      {!g.eligible ? " · Unavailable" : g.unknown ? " · Outcome unknown" : ""}
                    </option>
                  ))}
                </select>
              )}
              {view.waitSeconds > 0 ? (
                <p role="status">Rate limited. Retry unlocks after the provider wait, if audio has not expired.</p>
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
                  {view.format ? "Retry formatting" : selection ? "Retry section" : "Retry failed segments"}
                </Button>
              )}
            </>
          )}
        </>
      )}
      <Button size="sm" variant="secondary" onClick={() => void send({ ...id, action: "discard" })}>
        Discard dictation
      </Button>
      {error && <p role="alert">Action unavailable. Check the current session.</p>}
    </div>
  );
}
