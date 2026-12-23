/** A visual envelope for the recorder's normalized RMS, separate from speech detection. */
export function smoothVoiceLevel(previous: number, rms: number, elapsedMs: number): number {
  const floor = 0.064;
  const target = Math.sqrt(Math.max(0, Math.min(1, (rms - floor) / (1 - floor))));
  const timeConstant = target > previous ? 55 : 175;
  const weight = 1 - Math.exp(-Math.max(0, elapsedMs) / timeConstant);
  const level = previous + weight * (target - previous);
  return level < 0.005 ? 0 : level;
}

export function recordingClock(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
