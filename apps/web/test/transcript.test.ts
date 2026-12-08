import { describe, expect, it } from 'vitest';
import type { Segment, ServerMessage } from '@vaani/shared';
import { EMPTY_TRANSCRIPT, updateTranscript } from '../src/recording/transcript.ts';

const segment = (seq: number, overrides: Partial<Segment> = {}): Segment => ({
  id: `s${seq}`,
  seq,
  kind: 'speech',
  mode: 'codemix',
  originalText: `text ${seq}`,
  editedText: null,
  sourceText: null,
  startMs: seq * 1000,
  endMs: seq * 1000 + 900,
  language: 'hi-IN',
  ...overrides,
});
const partial = (seq: number, text: string): ServerMessage => ({
  type: 'transcript.partial',
  segmentId: `s${seq}`,
  seq,
  text,
  language: null,
});
const final = (s: Segment): ServerMessage => ({ type: 'transcript.final', segment: s });
const play = (...messages: ServerMessage[]) => messages.reduce(updateTranscript, EMPTY_TRANSCRIPT);
const ids = (items: Array<{ id: string }>) => items.map((item) => item.id);

describe('live transcript', () => {
  it('replaces interim text instead of appending it, then swaps in the final', () => {
    const interim = play(partial(0, 'aaj hum project'), partial(0, 'aaj hum product ke'));
    expect(interim).toEqual({ segments: [], interim: [{ id: 's0', seq: 0, text: 'aaj hum product ke' }] });
    expect(updateTranscript(interim, final(segment(0)))).toEqual({ segments: [segment(0)], interim: [] });
  });

  it('keeps spoken order when finals arrive out of order', () => {
    const transcript = play(partial(0, 'long'), partial(1, 'short'), final(segment(1)), final(segment(0)));
    expect(ids(transcript.segments)).toEqual(['s0', 's1']);
  });

  it('shows a repeated final once', () => {
    expect(play(final(segment(0)), final(segment(0))).segments).toHaveLength(1);
  });

  it('places a gap by time, even when it was noticed first', () => {
    const gap = segment(0, { id: 'gap', kind: 'gap', startMs: 1950, endMs: 2500 });
    expect(ids(play(final(gap), final(segment(1)), final(segment(3))).segments)).toEqual(['s1', 'gap', 's3']);
  });

  it('drops discarded interim text', () => {
    expect(play(partial(0, 'noise'), { type: 'transcript.discarded', segmentId: 's0' }).interim).toEqual([]);
  });
});
