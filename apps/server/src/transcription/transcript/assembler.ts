import { randomUUID } from 'node:crypto';
import type { TranscriptionMode } from '@vaani/shared';

export interface OpenSegment {
  readonly id: string;
  readonly seq: number;
  readonly mode: TranscriptionMode;
  /** Latest interim text. Each partial replaces the previous one. */
  draft: string;
  startedAt: number;
  endedAt: number | null;
  firstPartialMs: number | null;
}

interface TimeRange {
  startMs: number | null;
  endMs: number | null;
}

interface FinalizedSegment {
  segment: OpenSegment;
  /** Everything up to here is transcribed. Null while an earlier utterance is still open. */
  settledEndMs: number | null;
  /** This speech is already in the transcript; a replay after a reconnect covered it again. */
  duplicate: boolean;
}

/**
 * Turns a provider's utterance events into segments with a stable id and position.
 *
 * A segment gets both when its speech starts, not when its text is final. Finals can then arrive in
 * any order (a short utterance may finish before the long one preceding it) without disturbing the
 * transcript, and the browser can replace interim text in place.
 *
 * Utterance numbers belong to one provider stream; times are positions in the recording.
 */
export class TranscriptAssembler {
  private nextSeq: number;
  private open = new Map<number, OpenSegment>();
  private finalized = new Set<number>();
  /** Finalised while an earlier utterance was still open, so not yet safe to commit past. */
  private unsettled = new Map<number, TimeRange>();
  private transcribedBeforeReplay: TimeRange[] = [];

  constructor(nextSeq: number) {
    this.nextSeq = nextSeq;
  }

  get hasOpenSegments() {
    return this.open.size > 0;
  }

  /** Interim text exists that no final has replaced. */
  get hasUnfinishedText() {
    return [...this.open.values()].some((segment) => segment.draft !== '');
  }

  allocateSeq() {
    return this.nextSeq++;
  }

  speechStarted(utterance: number, mode: TranscriptionMode, now: number): OpenSegment {
    const existing = this.open.get(utterance);
    if (existing) return existing;
    const segment: OpenSegment = {
      id: randomUUID(),
      seq: this.allocateSeq(),
      mode,
      draft: '',
      startedAt: now,
      endedAt: null,
      firstPartialMs: null,
    };
    this.open.set(utterance, segment);
    return segment;
  }

  speechEnded(utterance: number, now: number) {
    const segment = this.open.get(utterance);
    if (segment) segment.endedAt = now;
  }

  /** Returns the segment if its interim text changed. */
  partial(utterance: number, text: string, mode: TranscriptionMode, now: number): OpenSegment | null {
    if (text === '' || this.finalized.has(utterance)) return null;
    const segment = this.speechStarted(utterance, mode, now);
    if (segment.draft === text) return null;
    segment.firstPartialMs ??= now - segment.startedAt;
    segment.draft = text;
    return segment;
  }

  /** Returns null if this utterance was already finalised. */
  finalize(utterance: number, range: TimeRange, mode: TranscriptionMode, now: number): FinalizedSegment | null {
    if (this.finalized.has(utterance)) return null;
    const segment = this.speechStarted(utterance, mode, now);
    this.open.delete(utterance);
    this.finalized.add(utterance);
    this.unsettled.set(utterance, range);

    const oldestOpen = Math.min(...this.open.keys());
    let settledEndMs: number | null = null;
    for (const [candidate, { endMs }] of this.unsettled) {
      if (candidate > oldestOpen) continue;
      this.unsettled.delete(candidate);
      if (endMs !== null) settledEndMs = Math.max(settledEndMs ?? 0, endMs);
    }
    return { segment, settledEndMs, duplicate: this.wasTranscribedBeforeReplay(range) };
  }

  /** Forgets the old stream's utterances and returns the interim segments that will never be finalised. */
  beginStream(): OpenSegment[] {
    const abandoned = [...this.open.values()];
    this.transcribedBeforeReplay.push(...this.unsettled.values());
    this.open.clear();
    this.unsettled.clear();
    this.finalized.clear();
    return abandoned;
  }

  private wasTranscribedBeforeReplay({ startMs, endMs }: TimeRange) {
    if (startMs === null || endMs === null) return false;
    const middle = (startMs + endMs) / 2;
    return this.transcribedBeforeReplay.some(
      (range) => range.startMs !== null && range.endMs !== null && middle >= range.startMs && middle <= range.endMs,
    );
  }
}
