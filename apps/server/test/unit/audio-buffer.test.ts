import { describe, expect, it } from 'vitest';
import { AudioBuffer } from '../../src/transcription/audio/audio-buffer.ts';

const chunk = (n: number) => Uint8Array.of(n);

function filled(count: number, capacity = 100) {
  const buffer = new AudioBuffer(0, capacity);
  for (let i = 0; i < count; i++) buffer.append(chunk(i));
  return buffer;
}

function drain(buffer: AudioBuffer) {
  const sent: number[] = [];
  for (let next = buffer.takeUnsent(); next; next = buffer.takeUnsent()) sent.push(next[0]!);
  return sent;
}

describe('AudioBuffer', () => {
  it('hands out chunks once, in order', () => {
    const buffer = filled(3);
    expect(drain(buffer)).toEqual([0, 1, 2]);
    expect(buffer.takeUnsent()).toBeNull();
  });

  it('replays everything uncommitted after a rewind', () => {
    const buffer = filled(5);
    drain(buffer);
    buffer.commitThrough(3);
    expect(buffer.rewind()).toBeNull();
    expect(drain(buffer)).toEqual([3, 4]);
  });

  it('never commits audio the provider has not been given', () => {
    const buffer = filled(5);
    buffer.takeUnsent();
    buffer.commitThrough(4);
    expect(buffer.committed).toBe(1);
    expect(drain(buffer)).toEqual([1, 2, 3, 4]);
  });

  it('does not move the committed position backwards', () => {
    const buffer = filled(5);
    drain(buffer);
    buffer.commitThrough(4);
    buffer.commitThrough(2);
    expect(buffer.committed).toBe(4);
  });

  it('stays within capacity and reports when unsent audio had to be dropped', () => {
    const buffer = filled(3, 3);
    expect(buffer.append(chunk(3))).toBe(false);
    expect(buffer.unsentCount).toBe(3);
    expect(buffer.rewind()).toEqual({ from: 0, to: 1 });
    expect(drain(buffer)).toEqual([1, 2, 3]);
  });

  it('can evict sent audio without loss, unless a replay turns out to need it', () => {
    const buffer = filled(3, 3);
    drain(buffer);
    expect(buffer.append(chunk(3))).toBe(true);
    expect(drain(buffer)).toEqual([3]);
    expect(buffer.rewind()).toEqual({ from: 0, to: 1 });
    expect(buffer.rewind()).toBeNull();
  });

  it('continues numbering from where an earlier recording left off', () => {
    const buffer = new AudioBuffer(250, 10);
    buffer.append(chunk(1));
    expect(buffer.nextSeq).toBe(251);
    expect(buffer.committed).toBe(250);
  });
});
