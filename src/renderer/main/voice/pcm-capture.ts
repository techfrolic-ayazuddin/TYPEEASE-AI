/** Synchronous sample sink for a single mono AudioWorklet input. */
import { offlinePolicy, rate, segmentFrames, wavHeader } from "../../../shared/capture-policy";

export type Segment = {
  version: 1;
  session: string;
  sequence: number;
  id: string;
  startFrame: number;
  endFrame: number;
  durationMs: number;
  byteLength: number;
  finalized: true;
  continuity: "contiguous";
  mime: "audio/wav";
  codec: "pcm_s16le";
  channels: 1;
  sampleRate: 16000;
  audio: Uint8Array<ArrayBuffer>;
};
export type End = "stop" | "capacity" | "duration";
export type Metric = Pick<Segment, "session" | "sequence" | "byteLength" | "durationMs" | "continuity"> & {
  finalizedUs: number;
  bufferedBytes: number;
};

function header(view: DataView, size: number) {
  view.setUint32(0, 0x52494646);
  view.setUint32(4, size - 8, true);
  view.setUint32(8, 0x57415645);
  view.setUint32(12, 0x666d7420);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, 2 * rate, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461);
  view.setUint32(40, size - wavHeader, true);
}

export class PcmCapture {
  private readonly policy;
  private readonly files: Segment[] = [];
  private block?: DataView<ArrayBuffer>;
  private frames = 0;
  private used = 0;
  private ended?: End;
  private discarded = false;
  private peak = 0;
  constructor(
    private readonly session: string,
    seconds: number,
    slots?: number,
    private readonly observe?: (row: Metric) => void,
    private readonly clock = () => performance.now(),
  ) {
    this.policy = offlinePolicy(seconds, slots);
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(session))
      throw new Error("Invalid session");
  }
  get reason() {
    return this.ended;
  }
  get peakBytes() {
    return this.peak;
  }
  get bufferedBytes() {
    return this.used + (this.block?.byteLength ?? 0);
  }
  // Return consumed frames. The caller must cease input immediately on a limit.
  write(offset: number, input: Float32Array) {
    if (this.ended || this.discarded) return 0;
    if (offset !== this.frames || !input.length) return this.invalid();
    const take = Math.min(input.length, this.policy.frames - this.frames);
    let i = 0;
    while (i < take) {
      if (!this.block) {
        this.block = new DataView(
          new ArrayBuffer(wavHeader + 2 * Math.min(segmentFrames, this.policy.frames - this.frames)),
        );
        this.peak = Math.max(this.peak, this.bufferedBytes);
      }
      // Compute segment boundaries once per input span, not per sample.
      const block = this.block;
      let byte = wavHeader + 2 * (this.frames % segmentFrames);
      const count = Math.min(take - i, (block.byteLength - byte) / 2);
      const end = i + count;
      for (; i < end; i++, byte += 2) {
        const value = input[i];
        if (!Number.isFinite(value)) return this.invalid();
        block.setInt16(byte, Math.max(-32768, Math.min(32767, Math.round(value * 32768))), true);
      }
      this.frames += count;
      if (byte === block.byteLength) {
        if (this.frames === this.policy.frames) this.ended = this.policy.end;
        this.seal();
        if (this.discarded || this.ended) return i;
      }
    }
    return take;
  }
  private invalid(): never {
    this.cancel();
    throw new Error("Invalid or discontinuous audio");
  }
  private seal() {
    if (!this.block) return;
    const t = this.observe ? this.clock() : 0;
    const sequence = this.files.length,
      startFrame = sequence * segmentFrames;
    const samples = this.frames - startFrame,
      byteLength = wavHeader + 2 * samples;
    header(this.block, byteLength);
    const source = new Uint8Array(this.block.buffer);
    const audio = source.length === byteLength ? source : source.slice(0, byteLength);
    if (audio !== source) {
      this.peak = Math.max(this.peak, this.bufferedBytes + byteLength);
      source.fill(0);
    }
    this.block = undefined;
    const file: Segment = {
      version: 1,
      session: this.session,
      sequence,
      id: this.session + "/" + sequence,
      startFrame,
      endFrame: this.frames,
      durationMs: (samples * 1000) / rate,
      byteLength,
      finalized: true,
      continuity: "contiguous",
      mime: "audio/wav",
      codec: "pcm_s16le",
      channels: 1,
      sampleRate: rate,
      audio,
    };
    this.files.push(file);
    this.used += byteLength;
    if (this.observe) {
      try {
        this.observe({
          session: this.session,
          sequence,
          byteLength,
          durationMs: file.durationMs,
          continuity: file.continuity,
          finalizedUs: Math.round((this.clock() - t) * 1000),
          bufferedBytes: this.used,
        });
      } catch {
        /* Optional diagnostics cannot own capture. */
      }
    }
  }
  stop(): readonly Segment[] {
    if (!this.discarded && !this.ended) {
      this.ended = "stop";
      this.seal();
    }
    return this.files;
  }
  cancel() {
    this.discarded = true;
    if (this.block) new Uint8Array(this.block.buffer).fill(0);
    this.block = undefined;
    for (const file of this.files) if (file.audio.byteLength) file.audio.fill(0);
    this.files.length = 0;
    this.used = 0;
  }
}
