/** Local-only WAV handoff. Require a separately known Stop cursor so a missing tail cannot pass. */
import { z } from "zod";
import { offlinePolicy, queueLimit, rate, segmentBytes, segmentFrames, wavHeader } from "./capture-policy";

export const segment = z
  .object({
    version: z.literal(1),
    session: z.string().uuid(),
    id: z.string().max(40),
    sequence: z
      .number()
      .int()
      .min(0)
      .max(queueLimit - 1),
    startFrame: z.number().int().nonnegative(),
    endFrame: z.number().int().positive(),
    durationMs: z.number().positive(),
    byteLength: z.number().int().max(segmentBytes),
    finalized: z.literal(true),
    continuity: z.literal("contiguous"),
    mime: z.literal("audio/wav"),
    codec: z.literal("pcm_s16le"),
    channels: z.literal(1),
    sampleRate: z.literal(rate),
    audio: z.instanceof(Uint8Array),
  })
  .strict();

export function validateSegments(session: string, seconds: number, stopFrame: number, input: unknown) {
  const policy = offlinePolicy(seconds);
  if (
    !Number.isSafeInteger(stopFrame) ||
    stopFrame < 1 ||
    stopFrame > policy.frames ||
    !Array.isArray(input) ||
    input.length !== Math.ceil(stopFrame / segmentFrames)
  )
    throw new Error("Incomplete recording");
  const files = [];
  for (let i = 0; i < input.length; i++) {
    files.push(validateSegment(session, seconds, stopFrame, i, input[i]));
  }
  return files;
}

export function validateSegment(
  session: string,
  seconds: number,
  stopFrame: number,
  i: number,
  input: unknown,
) {
  if (
    !Number.isSafeInteger(stopFrame) ||
    stopFrame > offlinePolicy(seconds).frames ||
    i * segmentFrames >= stopFrame
  )
    throw new Error("Invalid stop");
  const file = segment.parse(input);
  const start = i * segmentFrames,
    end = Math.min(stopFrame, start + segmentFrames),
    bytes = wavHeader + (end - start) * 2;
  const a = file.audio;
  if (
    file.session !== session ||
    file.sequence !== i ||
    file.id !== session + "/" + i ||
    file.startFrame !== start ||
    file.endFrame !== end ||
    file.durationMs !== ((end - start) * 1000) / rate ||
    file.byteLength !== bytes ||
    a.byteLength !== bytes ||
    a.buffer.byteLength !== bytes ||
    !(a.buffer instanceof ArrayBuffer)
  )
    throw new Error("Invalid segment boundary");
  const d = new DataView(a.buffer);
  if (
    d.getUint32(0) !== 0x52494646 ||
    d.getUint32(4, true) !== bytes - 8 ||
    d.getUint32(8) !== 0x57415645 ||
    d.getUint32(12) !== 0x666d7420 ||
    d.getUint32(16, true) !== 16 ||
    d.getUint16(20, true) !== 1 ||
    d.getUint16(22, true) !== 1 ||
    d.getUint32(24, true) !== rate ||
    d.getUint32(28, true) !== rate * 2 ||
    d.getUint16(32, true) !== 2 ||
    d.getUint16(34, true) !== 16 ||
    d.getUint32(36) !== 0x64617461 ||
    d.getUint32(40, true) !== bytes - wavHeader
  )
    throw new Error("Invalid WAV header");
  return file;
}
