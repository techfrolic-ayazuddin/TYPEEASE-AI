import { PcmCapture } from "../main/voice/pcm-capture";
import { rate } from "../../shared/capture-policy";

declare const currentFrame: number;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof Continuous): void;

class Continuous extends AudioWorkletProcessor {
  private readonly sink: PcmCapture;
  private base?: number;
  private frames = 0;
  private pendingClock = false;
  private previousSize = 0;
  private nextMeter = 0;
  private level = 0;
  private peak = 0;
  private done = false;

  constructor({ processorOptions }: { processorOptions: { session: string; seconds: number } }) {
    super();
    if (sampleRate !== rate) throw new Error("Unexpected sample rate");
    this.sink = new PcmCapture(processorOptions.session, processorOptions.seconds);
    this.port.onmessage = ({ data }) => {
      if (data === "stop") this.finish();
      else {
        this.done = true;
        this.sink.cancel();
      }
    };
  }
  private finish() {
    if (this.done) return;
    this.done = true;
    if (this.pendingClock) {
      this.sink.cancel();
      this.port.postMessage({ type: "discontinuity" });
      return;
    }
    this.port.postMessage({ type: "end", limit: this.sink.reason === "duration" });
    const files = this.sink.stop();
    if (!this.peak || this.frames < rate / 5) {
      this.sink.cancel();
      this.port.postMessage({ type: "empty" });
      return;
    }
    for (const file of files) this.port.postMessage({ type: "file", file }, [file.audio.buffer]);
    this.port.postMessage({ type: "final", frames: this.frames });
  }
  process(inputs: Float32Array[][]) {
    if (this.done) return false;
    const mono = inputs[0]?.[0];
    if (!mono) {
      if (this.base === undefined) return true;
      throw new Error("Input disconnected");
    }
    if (this.base === undefined) {
      this.base = currentFrame;
      this.port.postMessage({ type: "ready" });
    }
    // Chromium can repeat one 128-frame timestamp while still delivering the
    // next PCM block. Keep it provisional until the absolute clock catches up.
    // Stop and the duration limit must never flush an unconfirmed block.
    const offset = currentFrame - this.base;
    const repeated =
      !this.pendingClock && this.previousSize === 128 && mono.length === 128 && offset === this.frames - 128;
    const count = this.sink.write(repeated ? this.frames : offset, mono);
    this.pendingClock = repeated;
    this.previousSize = mono.length;
    this.frames += count;
    for (let i = 0; i < count; i++) this.level = Math.max(this.level, Math.abs(mono[i]));
    this.peak = Math.max(this.peak, this.level);
    if (this.frames >= this.nextMeter) {
      this.port.postMessage({ type: "level", elapsed: this.frames / 16, level: this.level });
      this.nextMeter = this.frames + rate / 20;
      this.level = 0;
    }
    if (this.sink.reason) this.finish();
    return !this.done;
  }
}
registerProcessor("typeease-continuous", Continuous);
