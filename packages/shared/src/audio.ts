/**
 * Audio travels as 16 kHz mono PCM16 in fixed 100 ms chunks. Because every chunk is the
 * same length, a chunk's sequence number is also its position in the recording.
 */
export const SAMPLE_RATE = 16_000;
export const CHUNK_MS = 100;
export const CHUNK_SAMPLES = (SAMPLE_RATE * CHUNK_MS) / 1000;
export const CHUNK_BYTES = CHUNK_SAMPLES * 2;

const HEADER_BYTES = 4;
export const AUDIO_FRAME_BYTES = HEADER_BYTES + CHUNK_BYTES;

export const chunksToMs = (chunks: number) => chunks * CHUNK_MS;
export const msToChunks = (ms: number) => Math.floor(ms / CHUNK_MS);

/** Wire layout: uint32 little-endian sequence number, then the PCM samples. */
export function encodeAudioFrame(seq: number, pcm: Int16Array): ArrayBuffer {
  const frame = new ArrayBuffer(HEADER_BYTES + pcm.byteLength);
  const view = new DataView(frame);
  view.setUint32(0, seq, true);
  for (let i = 0; i < pcm.length; i++) view.setInt16(HEADER_BYTES + i * 2, pcm[i]!, true);
  return frame;
}

export function decodeAudioFrame(frame: Uint8Array): { seq: number; pcm: Uint8Array } | null {
  if (frame.byteLength !== AUDIO_FRAME_BYTES) return null;
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  return { seq: view.getUint32(0, true), pcm: frame.subarray(HEADER_BYTES) };
}
