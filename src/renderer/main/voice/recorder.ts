/** Explicit, bounded MediaRecorder lifecycle. Every exit releases tracks, timers and the audio context. */
import { liveCapture } from "../../../shared/capture-policy";
import { MAX_VOICE_BYTES, MAX_VOICE_MS } from "../../../shared/voice";

/** The overlay recognises these two messages, so they are named. */
export const MICROPHONE_MUTED = "The microphone is muted. Unmute it and record again.";
export const MICROPHONE_ENDED = "The microphone stopped. Check that it is connected and record again.";

export function microphoneError(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Windows does not let TypeEase AI use the microphone. Allow it in Windows privacy settings, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "No microphone found. Connect one or choose another one.";
  if (name === "NotReadableError" || name === "AbortError")
    return "The microphone is busy or not connected. Close other apps that record, then try again.";
  return "Recording failed. Check your microphone and try again.";
}
export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private context: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private chunks: Blob[] = [];
  private bytes = 0;
  private generation = 0;
  private started = 0;
  private stopped = 0;
  private stopTimeout?: ReturnType<typeof setTimeout>;
  private startTimeout?: ReturnType<typeof setTimeout>;
  private abortStart: (() => void) | null = null;
  private heard = false;
  private complete: ((audio: { audio: Uint8Array<ArrayBuffer>; duration: number }) => void) | null = null;
  private fail: ((error: Error) => void) | null = null;
  private limited?: Promise<{ audio: Uint8Array<ArrayBuffer>; duration: number }>;
  constructor(
    private readonly tick: (elapsed: number, level: number) => void,
    private readonly onError: (message: string) => void = () => undefined,
    private readonly onLimit?: (reason: "duration" | "size") => void,
    private readonly tracksEnded?: () => void,
  ) {}
  async start(deviceId: string, authorize?: () => Promise<boolean>): Promise<void> {
    this.cancel();
    const generation = this.generation;
    if (!MediaRecorder.isTypeSupported("audio/webm;codecs=opus"))
      throw new Error("WebM recording is unavailable.");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: deviceId ? { deviceId: { exact: deviceId } } : true,
      video: false,
    });
    if (generation !== this.generation) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error("Recording cancelled.");
    }
    this.stream = stream;
    try {
      const live = () => {
        const tracks = stream.getAudioTracks();
        return stream.active && tracks.length > 0 &&
          tracks.every((track) => track.readyState === "live" && track.enabled && !track.muted);
      };
      if (!live()) throw new Error("Microphone is not ready.");
      this.context = new AudioContext();
      const analyser = this.context.createAnalyser();
      analyser.fftSize = 256;
      this.context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const recorder = new MediaRecorder(stream, {
        mimeType: "audio/webm;codecs=opus",
        audioBitsPerSecond: 64000,
      });
      this.recorder = recorder;
      recorder.ondataavailable = (e) => {
        if (generation !== this.generation) return;
        this.bytes += e.data.size;
        if (this.bytes > MAX_VOICE_BYTES) {
          this.reject("Recording exceeds the 8 MB limit. Record a shorter clip.");
          return;
        }
        if (e.data.size) this.chunks.push(e.data);
        // Reserve space for the encoder's final chunk. Never truncate a WebM.
        if (!this.complete && this.bytes >= MAX_VOICE_BYTES - 65536) this.reachLimit("size");
      };
      recorder.onerror = () => {
        if (generation === this.generation) this.reject("Recording failed. Record again.");
      };
      for (const track of stream.getAudioTracks()) {
        track.onmute = () => {
          if (generation === this.generation) this.reject(MICROPHONE_MUTED);
        };
        track.onended = () => {
          if (generation === this.generation) this.reject(MICROPHONE_ENDED);
        };
      }
      recorder.onstop = () => {
        if (generation !== this.generation) return;
        if (!this.complete) return this.reject("Microphone recording stopped unexpectedly.");
        const chunks = this.chunks;
        const complete = this.complete,
          fail = this.fail;
        const duration = Math.min(this.stopped - this.started, MAX_VOICE_MS);
        const heard = this.heard;
        this.cleanup();
        if (!heard || duration < 200) {
          fail?.(new Error("No speech activity detected. Check your microphone and record again."));
          return;
        }
        void new Blob(chunks, { type: "audio/webm" })
          .arrayBuffer()
          .then((buffer) => {
            if (generation !== this.generation) {
              new Uint8Array(buffer).fill(0);
              fail?.(new Error("Recording cancelled."));
              return;
            }
            complete?.({ audio: new Uint8Array(buffer), duration });
          })
          .catch(() => fail?.(new Error("Could not read recorded audio.")));
      };
      // Permission can outlive the hold. Ask again immediately before starting.
      if (authorize && !(await authorize())) throw new Error("Recording cancelled.");
      if (generation !== this.generation || !live()) throw new Error("Recording cancelled.");
      this.started = performance.now();
      await new Promise<void>((resolve, reject) => {
        this.abortStart = () => reject(new Error("Recording cancelled."));
        this.startTimeout = setTimeout(() => reject(new Error("Microphone start timed out.")), 12_000);
        recorder.onstart = () => {
          if (generation !== this.generation || recorder.state !== "recording" || !live()) {
            reject(new Error("Microphone is not ready."));
          } else resolve();
        };
        recorder.start(250);
      });
      if (generation !== this.generation || recorder.state !== "recording" || !live())
        throw new Error("Recording cancelled.");
      clearTimeout(this.startTimeout);
      recorder.onstart = null;
      this.abortStart = null;
      this.timer = setInterval(() => {
        if (generation !== this.generation || this.complete) return;
        if (!live()) return this.reject("The microphone is not available. Check it and record again.");
        analyser.getFloatTimeDomainData(samples);
        const level = Math.sqrt(samples.reduce((sum, n) => sum + n * n, 0) / samples.length);
        // Quiet input is advisory. Only digital zero throughout lacks signal.
        if (level > 0) this.heard = true;
        const elapsed = performance.now() - this.started;
        this.tick(Math.min(elapsed, MAX_VOICE_MS), Math.min(1, level * 8));
        if (elapsed >= MAX_VOICE_MS)
          this.reachLimit("duration");
      }, 100);
    } catch (error) {
      if (generation === this.generation) this.cancel();
      throw error;
    }
  }
  private reachLimit(reason: "duration" | "size") {
    if (this.complete || this.limited) return;
    if (!this.onLimit) return this.reject("Recording limit reached.");
    const generation = this.generation;
    const clip = this.stop();
    void clip.catch(() => undefined);
    if (generation !== this.generation) return;
    this.limited = clip;
    this.onLimit(reason);
  }
  stop(): Promise<{ audio: Uint8Array<ArrayBuffer>; duration: number }> {
    if (this.limited) {
      const clip = this.limited;
      this.limited = undefined;
      return clip;
    }
    return new Promise((resolve, reject) => {
      if (this.complete || !this.recorder || this.recorder.state !== "recording") {
        reject(new Error("Recording is unavailable."));
        return;
      }
      this.stopped = performance.now();
      this.complete = resolve;
      this.fail = reject;
      const generation = this.generation;
      this.stopTimeout = setTimeout(() => {
        if (generation === this.generation) this.reject("Recording did not finish. Try again.");
      }, liveCapture.drainMs);
      try {
        this.recorder.stop();
        // The final data event may be queued. Release the microphone immediately.
        if (generation === this.generation) this.releaseTracks();
      } catch {
        if (generation === this.generation) this.reject("Recording could not finish. Try again.");
      }
    });
  }
  cancel(): void {
    this.generation++;
    void this.limited?.then(clip => clip.audio.fill(0), () => undefined);
    this.limited = undefined;
    this.fail?.(new Error("Recording cancelled."));
    this.cleanup();
  }
  private reject(message: string): void {
    this.onError(message);
    this.fail?.(new Error(message));
    this.cancel();
  }
  private releaseTracks(): void {
    const tracks = this.stream?.getTracks();
    tracks?.forEach((track) => {
      track.onmute = null;
      track.onended = null;
      track.stop();
    });
    this.stream = null;
    if (tracks?.length && tracks.every(track => track.readyState === "ended")) this.tracksEnded?.();
  }
  private cleanup(): void {
    clearTimeout(this.stopTimeout);
    clearTimeout(this.startTimeout);
    this.abortStart?.();
    this.abortStart = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.recorder) {
      this.recorder.onstart = null;
      this.recorder.onstop = null;
      this.recorder.ondataavailable = null;
      this.recorder.onerror = null;
      try {
        if (this.recorder.state !== "inactive") this.recorder.stop();
      } catch {
        // A failed encoder shutdown must not keep the microphone open.
      }
    }
    this.recorder = null;
    this.releaseTracks();
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.chunks = [];
    this.bytes = 0;
    this.heard = false;
    this.complete = null;
    this.fail = null;
  }
}
