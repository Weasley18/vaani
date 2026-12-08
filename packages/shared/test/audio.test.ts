import { describe, expect, it } from 'vitest';
import { AUDIO_FRAME_BYTES, CHUNK_SAMPLES, decodeAudioFrame, encodeAudioFrame } from '../src/index.ts';

describe('audio frames', () => {
  it('round-trips the sequence number and samples', () => {
    const pcm = Int16Array.from({ length: CHUNK_SAMPLES }, (_, i) => (i % 2 ? -i : i));
    const frame = new Uint8Array(encodeAudioFrame(70_000, pcm));
    const decoded = decodeAudioFrame(frame);
    expect(decoded?.seq).toBe(70_000);
    const samples = new DataView(frame.buffer, 4);
    expect(samples.getInt16(2 * 1599, true)).toBe(-1599);
    expect(decoded?.pcm.byteLength).toBe(CHUNK_SAMPLES * 2);
  });

  it('decodes from a view into a larger buffer, as Node delivers it', () => {
    const frame = new Uint8Array(encodeAudioFrame(7, new Int16Array(CHUNK_SAMPLES)));
    const pooled = new Uint8Array(AUDIO_FRAME_BYTES + 10);
    pooled.set(frame, 10);
    expect(decodeAudioFrame(pooled.subarray(10))?.seq).toBe(7);
  });

  it('rejects frames of any other size', () => {
    expect(decodeAudioFrame(new Uint8Array(0))).toBeNull();
    expect(decodeAudioFrame(new Uint8Array(AUDIO_FRAME_BYTES + 2))).toBeNull();
  });
});
