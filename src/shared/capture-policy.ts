/** Legacy WebM policy. Extended PCM uses the frame policy below. */
export const liveCapture = Object.freeze({
  durationMs: 120_000,
  bytes: 8 * 1024 * 1024,
  drainMs: 2000,
  handoffMs: 3000,
  setupMs: 20_000,
  processingMs: 130_000,
});
/** Lifecycle phase in which a recorder stopped by itself. Fixed codes: no exception text, audio or device details. */
export const captureFaults = [
  "input", "settle", "empty-block", "pcm", "gap", "overlap", "meter", "end", "seal", "transfer",
  "processor", "connect", "context", "drain", "unconfirmed-clock",
] as const;
export type CaptureFault = (typeof captureFaults)[number];
export const rate = 16_000;
export const segmentFrames = 60 * rate;
export const wavHeader = 44;
export const segmentBytes = wavHeader + segmentFrames * 2;
export const queueLimit = 15;
export function offlinePolicy(seconds: number, slots = queueLimit) {
  if (
    ![30, 60, 120, 300, 600, 900].includes(seconds) ||
    !Number.isInteger(slots) ||
    slots < 1 ||
    slots > queueLimit
  )
    throw new RangeError("Unsupported offline capture policy");
  const frames = Math.min(seconds * rate, slots * segmentFrames);
  return Object.freeze({
    frames,
    count: Math.ceil(frames / segmentFrames),
    bytes: frames * 2 + Math.ceil(frames / segmentFrames) * wavHeader,
    end: frames < seconds * rate ? ("capacity" as const) : ("duration" as const),
  });
}
