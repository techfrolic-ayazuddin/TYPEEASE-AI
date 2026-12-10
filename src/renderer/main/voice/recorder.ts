/** Explicit, bounded MediaRecorder lifecycle. Every exit releases tracks, timers and the audio context. */
import { MAX_VOICE_BYTES, MAX_VOICE_MS } from "../../../shared/voice";

export function microphoneError(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone permission denied. Allow microphone access in Windows privacy settings, then retry.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "Microphone unavailable. Connect a microphone or choose another device.";
  if (name === "NotReadableError" || name === "AbortError")
    return "Microphone is busy or disconnected. Close other recording apps and retry.";
  return "Could not record audio. Check your microphone and retry.";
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
  private heard = false;
  private complete: ((audio: { audio: Uint8Array<ArrayBuffer>; duration: number }) => void) | null = null;
  private fail: ((error: Error) => void) | null = null;
  constructor(
    private readonly tick: (elapsed: number, level: number) => void,
    private readonly onError: (message: string) => void = () => undefined,
  ) {}
  async start(deviceId: string): Promise<void> {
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
      this.started = Date.now();
      recorder.ondataavailable = (e) => {
        if (generation !== this.generation) return;
        this.bytes += e.data.size;
        if (this.bytes > MAX_VOICE_BYTES) {
          this.reject("Recording exceeds the 8 MB limit. Record a shorter clip.");
          return;
        }
        if (e.data.size) this.chunks.push(e.data);
      };
      recorder.onerror = () => {
        if (generation === this.generation) this.reject("Microphone recording failed. Record again.");
      };
      stream
        .getAudioTracks()
        .forEach(
          (track) =>
            (track.onended = () => {
              if (generation === this.generation) this.reject("Microphone disconnected. Connect it and record again.");
            }),
        );
      recorder.onstop = () => {
        if (generation !== this.generation) return;
        const chunks = this.chunks;
        const complete = this.complete,
          fail = this.fail;
        const duration = Math.min(Date.now() - this.started, MAX_VOICE_MS);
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
      recorder.start(250);
      this.timer = setInterval(() => {
        if (generation !== this.generation) return;
        analyser.getFloatTimeDomainData(samples);
        const level = Math.sqrt(samples.reduce((sum, n) => sum + n * n, 0) / samples.length);
        if (level > 0.008) this.heard = true;
        const elapsed = Date.now() - this.started;
        this.tick(elapsed, Math.min(1, level * 8));
        if (elapsed >= MAX_VOICE_MS)
          this.reject("Recording reached the 2-minute limit. Record a shorter clip.");
      }, 100);
    } catch (error) {
      this.cleanup();
      throw error;
    }
  }
  stop(): Promise<{ audio: Uint8Array<ArrayBuffer>; duration: number }> {
    return new Promise((resolve, reject) => {
      if (!this.recorder || this.recorder.state !== "recording") {
        reject(new Error("Recording is unavailable."));
        return;
      }
      this.complete = resolve;
      this.fail = reject;
      this.recorder.stop();
    });
  }
  cancel(): void {
    this.generation++;
    this.fail?.(new Error("Recording cancelled."));
    this.cleanup();
  }
  private reject(message: string): void {
    this.onError(message);
    this.fail?.(new Error(message));
    this.cancel();
  }
  private cleanup(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.recorder) {
      this.recorder.onstop = null;
      this.recorder.ondataavailable = null;
      this.recorder.onerror = null;
      if (this.recorder.state !== "inactive") this.recorder.stop();
    }
    this.recorder = null;
    this.stream?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    this.stream = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.chunks = [];
    this.bytes = 0;
    this.heard = false;
    this.complete = null;
    this.fail = null;
  }
}
