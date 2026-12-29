/** Whole seconds until a fixed time, for retention and rate-limit labels. Zero once it has passed. */
import { useEffect, useState } from "react";

const remaining = (until?: number) => (until ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : 0);

export function useCountdown(until?: number): number {
  const [seconds, setSeconds] = useState(() => remaining(until));
  useEffect(() => {
    setSeconds(remaining(until));
    if (!until) return;
    const timer = setInterval(() => {
      const left = remaining(until);
      setSeconds(left);
      if (!left) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return seconds;
}
export const minutesAndSeconds = (seconds: number) =>
  Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
