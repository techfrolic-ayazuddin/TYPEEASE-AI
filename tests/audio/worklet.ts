/** Test entry only. One graph, one input, no device or provider access. */
import { PcmCapture } from "../../src/renderer/main/voice/pcm-capture";
import { rate } from "../../src/shared/capture-policy";
declare const sampleRate: number, currentFrame: number;
declare class AudioWorkletProcessor {
  port: MessagePort;
}
declare function registerProcessor(name: string, ctor: typeof FixtureProcessor): void;
class FixtureProcessor extends AudioWorkletProcessor {
  private readonly sink: PcmCapture;
  private readonly stopFrame: number;
  constructor({
    processorOptions: o,
  }: {
    processorOptions: { session: string; seconds: number; stopFrame: number };
  }) {
    super();
    if (sampleRate !== rate) throw new Error("Unexpected sample rate");
    this.sink = new PcmCapture(o.session, o.seconds);
    this.stopFrame = o.stopFrame;
  }
  process(inputs: Float32Array[][]) {
    const block = inputs[0][0];
    if (!block || inputs[0].length !== 1) throw new Error("Missing mono input");
    const consumed = this.sink.write(currentFrame, block.subarray(0, this.stopFrame - currentFrame));
    if (this.sink.reason || currentFrame + consumed === this.stopFrame) {
      for (const file of this.sink.stop()) this.port.postMessage(file, [file.audio.buffer]);
      this.port.postMessage({ reason: this.sink.reason, peak: this.sink.peakBytes });
      this.sink.cancel();
      return false;
    }
    return true;
  }
}
registerProcessor("fixture", FixtureProcessor);
