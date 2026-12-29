import { PcmCapture } from "../main/voice/pcm-capture";
import { rate } from "../../shared/capture-policy";

declare const currentFrame: number;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof Continuous): void;

/** Steady input needed before Listening is announced, and how long to wait for it. */
const settleBlocks = 8;
const settleLimit = 125;

class Continuous extends AudioWorkletProcessor {
  private readonly sink: PcmCapture;
  private base?: number;
  private lastIdleFrame?: number;
  private stableTicks = 0;
  private frames = 0;
  private pendingClock = false;
  private previousSize = 0;
  private nextMeter = 0;
  private level = 0;
  private peak = 0;
  private done = false;
  private step = "input";
  private held: { frame: number; pcm: Float32Array }[] = [];
  private unsettled = 0;
  private restarts = 0;
  private fault(error: unknown, size: number): never {
    this.done = true;
    this.release();
    // No exception messages, paths, source snippets, session IDs or samples.
    const locations = error instanceof Error ? error.stack?.match(/:\d+:\d+/g)?.slice(0, 4) : undefined;
    this.port.postMessage({
      type: "fault",
      step: this.step,
      frames: this.frames,
      size,
      delta: currentFrame - (this.base ?? currentFrame) - this.frames,
      pending: this.pendingClock,
      locations,
    });
    throw error;
  }

  constructor({ processorOptions }: { processorOptions: { session: string; seconds: number } }) {
    super();
    if (sampleRate !== rate) throw new Error("Unexpected sample rate");
    this.sink = new PcmCapture(processorOptions.session, processorOptions.seconds);
    this.port.onmessage = ({ data }) => {
      if (data === "stop") {
        try {
          this.finish();
        } catch (error) {
          this.fault(error, 0);
        }
      } else {
        this.done = true;
        this.release();
        this.sink.cancel();
        this.port.onmessage = null;
        this.port.postMessage({ type: "cancelled" });
      }
    };
  }
  private release() {
    for (const block of this.held) block.pcm.fill(0);
    this.held = [];
  }
  private finish() {
    if (this.done) return;
    this.done = true;
    this.release();
    if (this.pendingClock && this.base !== undefined) {
      this.sink.cancel();
      this.port.postMessage({ type: "discontinuity" });
      return;
    }
    this.step = "end";
    this.port.postMessage({ type: "end", limit: this.sink.reason === "duration" });
    this.step = "seal";
    const files = this.sink.stop();
    if (!this.peak || this.frames < rate / 5) {
      this.sink.cancel();
      this.port.postMessage({ type: "empty" });
      return;
    }
    this.step = "transfer";
    for (const file of files) this.port.postMessage({ type: "file", file }, [file.audio.buffer]);
    this.port.onmessage = null;
    this.port.postMessage({ type: "final", frames: this.frames });
  }
  process(inputs: Float32Array[][]) {
    if (this.done) return false;
    const mono = inputs[0]?.[0];
    try {
      return this.capture(mono);
    } catch (error) {
      this.fault(error, mono?.length ?? 0);
    }
  }
  private capture(mono?: Float32Array) {
    this.step = "input";
    if (!mono) {
      // Let the render clock settle without any source attached. A jump
      // between the first two callbacks must never consume a speech block.
      if (this.base === undefined) {
        if (this.stableTicks < 2) {
          this.stableTicks =
            this.lastIdleFrame !== undefined && currentFrame === this.lastIdleFrame + 128
              ? this.stableTicks + 1
              : 0;
          this.lastIdleFrame = currentFrame;
          if (this.stableTicks === 2) this.port.postMessage({ type: "primed" });
        }
        return true;
      }
      throw new Error("Input disconnected");
    }
    return this.base === undefined ? this.settle(mono) : this.accept(currentFrame - this.base, mono);
  }
  /**
   * Attaching the source can move the render clock once. Nothing has been promised before Listening, so a jump here
   * starts the count again from the new position. After Listening the same jump always ends the recording.
   */
  private settle(mono: Float32Array) {
    this.step = "settle";
    if (++this.unsettled > settleLimit) throw new Error("Input clock did not settle");
    const last = this.held.at(-1);
    let frame = currentFrame;
    let repeated = false;
    if (last) {
      const next = last.frame + last.pcm.length;
      repeated = !this.pendingClock && last.pcm.length === 128 && mono.length === 128 && currentFrame === next - 128;
      if (repeated) frame = next;
      else if (currentFrame !== next) {
        this.release();
        this.restarts++;
      }
    }
    this.pendingClock = repeated;
    this.held.push({ frame, pcm: mono.slice() });
    if (this.held.length < settleBlocks || repeated) return true;
    this.base = this.held[0].frame;
    this.port.postMessage({ type: "ready", restarts: this.restarts });
    for (const block of this.held) this.accept(block.frame - this.base, block.pcm);
    this.release();
    return true;
  }
  private accept(offset: number, mono: Float32Array) {
    // Chromium can repeat one 128-frame timestamp while still delivering the
    // next PCM block. Keep it provisional until the absolute clock catches up.
    // Stop and the duration limit must never flush an unconfirmed block.
    const repeated =
      !this.pendingClock && this.previousSize === 128 && mono.length === 128 && offset === this.frames - 128;
    this.step = !mono.length
      ? "empty-block"
      : repeated || offset === this.frames
        ? "pcm"
        : offset > this.frames
          ? "gap"
          : "overlap";
    const count = this.sink.write(repeated ? this.frames : offset, mono);
    this.step = "meter";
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
