/** Development fixture only. No media permission, IPC or provider capability. */
import { PcmCapture } from "../../src/renderer/main/voice/pcm-capture";
import { validateSegments } from "../../src/shared/audio-segments";
import type { VoiceDiagnosticTrace } from "../../src/main/voice/hold-diagnostics";

export class OfflineSession {
  private readonly capture: PcmCapture;
  private readonly timer: ReturnType<typeof setTimeout>;
  private cursor = 0;
  private closed = false;
  private released = false;
  constructor(
    private readonly id: string,
    private readonly seconds: number,
    private readonly handsFree: boolean,
    private readonly detach: () => void,
    private readonly trace?: VoiceDiagnosticTrace,
    slots?: number,
  ) {
    this.capture = new PcmCapture(
      id,
      seconds,
      slots,
      trace ? (row) => trace("segment-sealed", undefined, row) : undefined,
    );
    this.timer = setTimeout(() => this.stop(id), seconds * 1000);
  }
  get reason() {
    return this.capture.reason;
  }
  get buffered() {
    return this.capture.bufferedBytes;
  }
  feed(id: string, offset: number, block: Float32Array) {
    if (id !== this.id || this.closed) return 0;
    try {
      const n = this.capture.write(offset, block);
      this.cursor += n;
      if (this.capture.reason) this.stop(id);
      return n;
    } catch (e) {
      this.cancel();
      throw e;
    }
  }
  release(id: string) {
    if (!this.handsFree) this.stop(id);
  }
  stop(id: string) {
    if (id !== this.id || this.closed) return;
    const t = performance.now();
    this.close();
    this.capture.stop();
    if (this.capture.reason !== "stop") this.trace?.("capture-limit", this.capture.reason, { session: id });
    this.trace?.("recorder-finalized", undefined, {
      session: id,
      stopToFinalMs: Math.round(performance.now() - t),
      bufferedBytes: this.buffered,
    });
  }
  private close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.detach();
  }
  claim() {
    const files = this.read();
    this.released = true;
    return {
      session: this.id,
      seconds: this.seconds,
      stopFrame: this.cursor,
      release:()=>this.capture.cancel(),
      reason: this.reason ?? "unknown",
      files,
    };
  }
  read() {
    if (!this.closed || this.released) throw new Error("Unavailable");
    return validateSegments(this.id, this.seconds, this.cursor, this.capture.stop());
  }
  cancel() {
    if (this.released) return;
    this.released = true;
    this.close();
    this.capture.cancel();
    this.trace?.("segment-cleanup", "discarded", { session: this.id, bufferedBytes: this.buffered });
  }
}
