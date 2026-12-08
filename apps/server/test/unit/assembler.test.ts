import { describe, expect, it } from 'vitest';
import { TranscriptAssembler } from '../../src/transcription/transcript/assembler.ts';

const range = (startMs: number, endMs: number) => ({ startMs, endMs });

describe('TranscriptAssembler', () => {
  it('replaces interim text and keeps the same segment through to the final', () => {
    const assembler = new TranscriptAssembler(0);
    const started = assembler.speechStarted(0, 'codemix', 1000);
    expect(assembler.partial(0, 'Aaj hum project', 'codemix', 1300)?.draft).toBe('Aaj hum project');
    const revised = assembler.partial(0, 'Aaj hum product ke baare mein', 'codemix', 1600);
    expect(revised).toMatchObject({ id: started.id, draft: 'Aaj hum product ke baare mein', firstPartialMs: 300 });
    expect(assembler.finalize(0, range(0, 2000), 'codemix', 2200)?.segment.id).toBe(started.id);
  });

  it('ignores repeated partials, and partials that arrive after the final', () => {
    const assembler = new TranscriptAssembler(0);
    expect(assembler.partial(0, 'hello', 'codemix', 0)).not.toBeNull();
    expect(assembler.partial(0, 'hello', 'codemix', 10)).toBeNull();
    assembler.finalize(0, range(0, 500), 'codemix', 20);
    expect(assembler.partial(0, 'hello again', 'codemix', 30)).toBeNull();
    expect(assembler.hasOpenSegments).toBe(false);
  });

  it('returns a final only once', () => {
    const assembler = new TranscriptAssembler(0);
    expect(assembler.finalize(0, range(0, 500), 'codemix', 0)).not.toBeNull();
    expect(assembler.finalize(0, range(0, 500), 'codemix', 1)).toBeNull();
  });

  it('keeps spoken order when a later utterance is finalised first', () => {
    const assembler = new TranscriptAssembler(0);
    assembler.speechStarted(0, 'codemix', 0);
    assembler.speechStarted(1, 'codemix', 10);
    const second = assembler.finalize(1, range(3000, 4000), 'codemix', 20)!;
    expect(second.segment.seq).toBe(1);
    expect(second.settledEndMs).toBeNull();
    const first = assembler.finalize(0, range(0, 2500), 'codemix', 30)!;
    expect(first.segment.seq).toBe(0);
    expect(first.settledEndMs).toBe(4000);
  });

  it('settles up to a finished utterance while the next one is being spoken', () => {
    const assembler = new TranscriptAssembler(0);
    assembler.speechStarted(0, 'codemix', 0);
    assembler.speechStarted(1, 'codemix', 10);
    expect(assembler.finalize(0, range(0, 2500), 'codemix', 20)?.settledEndMs).toBe(2500);
    expect(assembler.hasOpenSegments).toBe(true);
  });

  it('abandons interim text on a new stream and reuses utterance numbers safely', () => {
    const assembler = new TranscriptAssembler(0);
    const lost = assembler.speechStarted(0, 'codemix', 0);
    expect(assembler.beginStream()).toEqual([lost]);
    const replayed = assembler.finalize(0, range(0, 2000), 'codemix', 100)!;
    expect(replayed).toMatchObject({ duplicate: false, segment: { seq: 1 } });
  });

  it('flags speech that a replay transcribes for the second time', () => {
    const assembler = new TranscriptAssembler(0);
    assembler.speechStarted(0, 'codemix', 0);
    assembler.speechStarted(1, 'codemix', 10);
    assembler.finalize(1, range(3000, 4000), 'codemix', 20);
    assembler.beginStream();
    expect(assembler.finalize(0, range(0, 2500), 'codemix', 30)?.duplicate).toBe(false);
    expect(assembler.finalize(1, range(3050, 4050), 'codemix', 40)?.duplicate).toBe(true);
  });

  it('numbers segments after the ones already stored', () => {
    expect(new TranscriptAssembler(12).speechStarted(0, 'codemix', 0).seq).toBe(12);
  });
});
