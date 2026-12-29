/** A finished recording that waits in main-process memory. Nothing is sent again without a click. */
import { useEffect, useRef, useState } from "react";
import type { VoiceRecovery } from "../../../shared/voice";
import { Button } from "../../../shared/ui/Button";
import { minutesAndSeconds, useCountdown } from "../../../shared/ui/useCountdown";

export function KeptRecording({ recovery, provider, onRetry, onDiscard, onExpired }: {
  recovery: VoiceRecovery;
  provider: string;
  onRetry: (confirmCharge: boolean) => void;
  onDiscard: () => void;
  onExpired: () => void;
}) {
  const left = useCountdown(recovery.expiresAt);
  const [unlocksAt] = useState(() => Date.now() + recovery.waitSeconds * 1000);
  const wait = useCountdown(recovery.waitSeconds ? unlocksAt : undefined);
  const [confirm, setConfirm] = useState(false);
  const warning = useRef<HTMLDivElement>(null);
  const expired = useRef(onExpired);
  expired.current = onExpired;
  useEffect(() => {
    const timer = setTimeout(() => expired.current(), Math.max(0, recovery.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [recovery.expiresAt]);
  useEffect(() => {
    if (confirm) warning.current?.focus();
  }, [confirm]);
  return (
    <section aria-label="Kept recording" className="space-y-3 rounded-lg border border-line bg-surface-2 p-4">
      <p className="text-body text-fg">
        Your recording ({minutesAndSeconds(recovery.seconds)}) is kept in memory.{" "}
        {recovery.held ? "Nothing has been sent." : ""}
      </p>
      <p className="text-small text-fg-muted tabular-nums">
        {/* The countdown is visual only. Screen readers get the fixed limit once. */}
        <span aria-hidden="true">Deleted in {minutesAndSeconds(left)}.</span>
        <span className="sr-only">Deleted five minutes after recording stopped.</span>{" "}
        {recovery.held ? "Transcribe" : "Retry"} sends it to {provider}.
      </p>
      {confirm ? (
        <div ref={warning} tabIndex={-1} role="group" aria-label="Confirm retry" className="space-y-3 outline-none">
          <p role="alert" className="text-small text-fg">
            The previous request may have been billed. Retrying may cost extra.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => onRetry(true)}>Retry anyway</Button>
            <Button size="sm" variant="secondary" onClick={() => setConfirm(false)}>Back</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={wait > 0} onClick={() => (recovery.uncertain ? setConfirm(true) : onRetry(false))}>
            {recovery.held ? "Transcribe" : "Retry transcription"}
            {wait > 0 && " in " + minutesAndSeconds(wait)}
          </Button>
          <Button size="sm" variant="secondary" onClick={onDiscard}>Discard recording</Button>
        </div>
      )}
    </section>
  );
}
