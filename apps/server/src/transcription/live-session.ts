import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { FastifyBaseLogger } from 'fastify';
import {
  CHUNK_BYTES,
  CHUNK_MS,
  RECONNECT_GRACE_MS,
  chunksToMs,
  msToChunks,
  transition,
  type LiveErrorCode,
  type Segment,
  type ServerMessage,
  type SessionState,
  type StopReason,
  type StoredStatus,
  type TranscriptionMode,
} from '@vaani/shared';
import type { Usage } from '../metrics/usage.ts';
import { AudioArchive, type AudioStore } from '../sessions/audio-store.ts';
import { toSegment, toSessionSummary, type SegmentRow, type SessionRow } from '../sessions/mappers.ts';
import type { NewSegment, RecordingMetrics, RecordingStore } from '../sessions/recording-store.ts';
import { AudioBuffer } from './audio/audio-buffer.ts';
import {
  ProviderError,
  type FinalResult,
  type ProviderErrorKind,
  type ProviderStream,
  type StreamEvents,
  type TranscriptionProvider,
} from './providers/types.ts';
import { TranscriptAssembler, type OpenSegment } from './transcript/assembler.ts';

export interface ClientConnection {
  send(message: ServerMessage): void;
  close(reason: 'finished' | 'replaced' | 'restarting'): void;
}

export interface LiveSessionTiming {
  clientGraceMs: number;
  maxPauseMs: number;
  progressIntervalMs: number;
  providerRetryDelaysMs: number[];
}

export const DEFAULT_TIMING: LiveSessionTiming = {
  clientGraceMs: RECONNECT_GRACE_MS,
  maxPauseMs: 15 * 60_000,
  progressIntervalMs: 2_000,
  providerRetryDelaysMs: [500, 1_000, 2_000, 4_000, 8_000],
};

export interface LiveSessionDeps {
  provider: TranscriptionProvider;
  store: RecordingStore;
  audioStore: AudioStore;
  usage: Usage;
  log: FastifyBaseLogger;
  timing: LiveSessionTiming;
  onFinished(): void;
}

/** One minute, matching what the browser holds on to. Roughly 2 MB per recording. */
const BUFFER_CHUNKS = 600;
/** About one second of base64 audio waiting in the provider socket means it is not keeping up. */
const PROVIDER_HIGH_WATER_BYTES = 48_000;
/** While nobody is speaking, audio older than this cannot be the start of an utterance still being detected. */
const SILENCE_MARGIN_CHUNKS = 20;
/** Audio may run ahead of the clock by what a browser can legitimately resend after an outage. */
const MAX_AUDIO_LEAD_MS = chunksToMs(BUFFER_CHUNKS) + 5_000;
const WRITE_RETRY_DELAYS_MS = [200, 1_000, 3_000];
const FINISH_ATTEMPTS = 3;

const SILENT_CHUNK = new Uint8Array(CHUNK_BYTES);

/** Modes whose final text is no longer in the language that was spoken. */
const keepsSourceText = (mode: TranscriptionMode) => mode === 'translate' || mode === 'translit';

/**
 * One recording, from the first audio chunk to the stored transcript.
 *
 * Providers cannot resume a dropped stream, so a recording is a series of streams. Pausing ends one,
 * resuming opens the next, and recovering from a failure is the same step with the uncommitted audio
 * replayed into it.
 *
 * Anything that opens or ends a stream goes through `enqueue`, so a pause, a provider failure and a
 * stop arriving together are handled one after the other.
 */
export class LiveSession {
  readonly id: string;
  readonly userId: string;
  private state: SessionState = 'CONNECTING';
  private session: SessionRow;
  private readonly deps: LiveSessionDeps;
  private readonly log: FastifyBaseLogger;

  private client: ClientConnection | null = null;
  private stream: ProviderStream | null = null;
  private streamGeneration = 0;
  private streamBaseMs = 0;
  private streamOpenedAt = 0;
  /** A stream broke mid-sentence and that audio has not been replayed yet. */
  private awaitingReplay = false;

  private readonly buffer: AudioBuffer;
  private readonly assembler: TranscriptAssembler;
  private readonly archive: AudioArchive | null;
  private readonly segments: Segment[];
  private mode: TranscriptionMode;
  private readonly startSeq: number;
  private readonly startedAt = Date.now();
  private readonly allowanceMs: number;
  private readonly limitReason: StopReason;
  /** Position stored in the database. Only this much may be forgotten by the browser. */
  private persistedSeq: number;

  private lifecycle: Promise<void> = Promise.resolve();
  private writes: Promise<void> = Promise.resolve();
  private archiving: Promise<void> = Promise.resolve();
  private storageError: unknown = null;
  private stopReason: StopReason | null = null;
  private usageEntry: number | null = null;
  private unrecordedUsageMs = 0;
  private graceTimer: NodeJS.Timeout | undefined;
  private pauseTimer: NodeJS.Timeout | undefined;
  private readonly progressTimer: NodeJS.Timeout;

  private readonly metrics: RecordingMetrics = {
    billedAudioMs: 0,
    processingMs: 0,
    lostAudioMs: 0,
    maxQueueMs: 0,
    clientReconnects: 0,
    providerReconnects: 0,
    errorCount: 0,
    providerRequestIds: [],
  };

  constructor(
    stored: { session: SessionRow; segments: SegmentRow[] },
    limits: { allowanceMs: number; reason: StopReason },
    deps: LiveSessionDeps,
  ) {
    this.session = stored.session;
    this.id = stored.session.id;
    this.userId = stored.session.userId;
    this.mode = stored.session.mode;
    this.deps = deps;
    this.log = deps.log.child({ sessionId: this.id, provider: deps.provider.info.id });
    this.allowanceMs = limits.allowanceMs;
    this.limitReason = limits.reason;

    this.segments = stored.segments.map(toSegment);
    this.startSeq = msToChunks(stored.session.committedMs);
    this.persistedSeq = this.startSeq;
    this.buffer = new AudioBuffer(this.startSeq, BUFFER_CHUNKS);
    this.assembler = new TranscriptAssembler((stored.segments.at(-1)?.seq ?? -1) + 1);
    this.archive = stored.session.keepAudio ? new AudioArchive(deps.audioStore, this.id) : null;
    this.progressTimer = setInterval(() => this.saveProgress(), deps.timing.progressIntervalMs);
  }

  start(client: ClientConnection) {
    this.client = client;
    this.enqueue(async () => {
      await this.store(() => this.deps.store.saveProgress(this.id, { ...this.progress(), status: 'recording' }));
      await this.openStream();
      this.setState('RECORDING');
      this.announce();
      this.log.info({ mode: this.mode, language: this.session.language }, 'recording started');
    });
  }

  /** Called when the browser comes back on a new connection. */
  reattach(client: ClientConnection) {
    this.client?.close('replaced');
    this.client = client;
    clearTimeout(this.graceTimer);
    this.metrics.clientReconnects++;
    this.log.info({ nextAudioSeq: this.buffer.nextSeq }, 'browser reconnected');
    if (this.state === 'CONNECTING') return;
    this.announce();
    if (this.stopReason) this.send({ type: 'session.finalizing', reason: this.stopReason });
    else if (this.state === 'RECONNECTING') this.send({ type: 'session.reconnecting' });
  }

  get hasClient() {
    return this.client !== null;
  }

  detach(client: ClientConnection) {
    if (this.client !== client) return;
    this.client = null;
    if (this.isFinished || this.stopReason) return;
    this.log.info('browser disconnected, waiting for it to return');
    // The provider stream stays open meanwhile, so a short drop does not cut a sentence in two.
    this.graceTimer = setTimeout(() => this.stop('client_lost'), this.deps.timing.clientGraceMs);
  }

  acceptAudio(seq: number, pcm: Uint8Array) {
    if (this.stopReason || this.isFinished) return;
    const expected = this.buffer.nextSeq;
    if (seq < expected) return; // Resent after a reconnect, but it had arrived the first time.

    const aheadMs = chunksToMs(seq - this.startSeq) - (Date.now() - this.startedAt);
    if (aheadMs > MAX_AUDIO_LEAD_MS) {
      this.enqueue(() => this.fail('audio_too_fast', 'Audio is arriving faster than it can be recorded.'));
      return;
    }

    if (seq > expected) {
      // Silence stands in for what is missing, which keeps provider timestamps aligned with the recording.
      this.recordGap(expected, seq);
      for (let missing = expected; missing < seq; missing++) this.append(missing, SILENT_CHUNK);
    }
    this.append(seq, pcm);
    this.pump();
    this.send({ type: 'audio.received', received: this.buffer.nextSeq, committed: this.persistedSeq });

    if (chunksToMs(this.buffer.nextSeq - this.startSeq) >= this.allowanceMs) this.stop(this.limitReason);
  }

  pause() {
    this.enqueue(async () => {
      if (this.state !== 'RECORDING' && this.state !== 'RECONNECTING') return;
      await this.finishStream();
      this.setState('PAUSED');
      this.send({ type: 'session.paused' });
      this.pauseTimer = setTimeout(() => this.stop('idle'), this.deps.timing.maxPauseMs);
    });
  }

  resume() {
    this.enqueue(async () => {
      if (this.state !== 'PAUSED') return;
      clearTimeout(this.pauseTimer);
      await this.openStream();
      this.setState('RECORDING');
      this.send({ type: 'session.resumed' });
    });
  }

  setMode(mode: TranscriptionMode) {
    if (!this.deps.provider.info.modes.includes(mode)) {
      this.sendError('invalid_message', 'This engine does not support that mode.', false);
    } else if (this.stream) {
      this.stream.setMode(mode);
    } else {
      this.applyMode(mode);
    }
  }

  /** Transcribes what is still buffered, stores it and closes the recording. Resolves when all of it is done. */
  stop(reason: StopReason): Promise<void> {
    if (this.stopReason || this.isFinished) return this.lifecycle;
    this.stopReason = reason;
    return this.enqueue(async () => {
      if (this.isFinished) return;
      this.setState('FINALIZING');
      this.send({ type: 'session.finalizing', reason });
      await this.finishStream();
      await this.writes;
      if (this.storageError) throw this.storageError;
      const endedByUs = reason === 'client_lost' || reason === 'shutdown';
      await this.finish('COMPLETED', endedByUs ? 'interrupted' : 'completed');
      if (reason === 'shutdown') {
        // Looks like a dropped connection to the browser, which then continues on the next instance.
        this.client?.close('restarting');
      } else {
        this.send({ type: 'session.completed', session: this.summary(), reason });
        this.client?.close('finished');
      }
    });
  }

  private get isFinished() {
    return this.state === 'COMPLETED' || this.state === 'FAILED';
  }

  private setState(next: SessionState) {
    if (next === this.state) return;
    this.state = transition(this.state, next);
  }

  private enqueue(step: () => Promise<void>): Promise<void> {
    this.lifecycle = this.lifecycle.then(async () => {
      if (this.isFinished) return;
      try {
        await step();
      } catch (error) {
        await this.failWith(error);
      }
    });
    return this.lifecycle;
  }

  // --- Audio -------------------------------------------------------------------------------------

  private append(seq: number, pcm: Uint8Array) {
    const fitted = this.buffer.append(pcm);
    if (this.archive) {
      const archive = this.archive;
      this.archiving = this.archiving
        .then(() => archive.write(seq, pcm))
        .catch((error) => this.log.error({ err: error }, 'could not store recording audio'));
    }
    if (!fitted && this.stream) {
      // The stream is open but a full minute behind. A fresh one can continue from what is still buffered.
      this.log.warn('provider stopped keeping up, replacing its stream');
      this.stream.abort();
      this.handleStreamFailure(new ProviderError('unavailable', 'The speech engine stopped accepting audio.'));
    }
  }

  private pump() {
    const { stream, buffer } = this;
    if (stream) {
      while (stream.queuedBytes < PROVIDER_HIGH_WATER_BYTES) {
        const chunk = buffer.takeUnsent();
        if (!chunk) break;
        stream.send(chunk);
        this.metrics.billedAudioMs += CHUNK_MS;
        this.unrecordedUsageMs += CHUNK_MS;
      }
      if (!this.assembler.hasOpenSegments) buffer.commitThrough(buffer.sentThrough - SILENCE_MARGIN_CHUNKS);
    }
    this.metrics.maxQueueMs = Math.max(this.metrics.maxQueueMs, chunksToMs(buffer.unsentCount));
  }

  private recordGap(from: number, to: number) {
    const lostMs = chunksToMs(to - from);
    this.metrics.lostAudioMs += lostMs;
    this.log.warn({ lostMs, fromMs: chunksToMs(from) }, 'audio could not be transcribed');
    this.commitSegment({
      id: randomUUID(),
      seq: this.assembler.allocateSeq(),
      kind: 'gap',
      mode: this.mode,
      originalText: '',
      sourceText: null,
      startMs: chunksToMs(from),
      endMs: chunksToMs(to),
      language: null,
      firstPartialMs: null,
      finalizationMs: null,
    });
  }

  // --- Provider streams --------------------------------------------------------------------------

  private async openStream() {
    const { provider, timing } = this.deps;
    const generation = ++this.streamGeneration;
    if (this.assembler.hasOpenSegments) this.awaitingReplay = true;
    this.discardInterim();
    for (let attempt = 0; ; attempt++) {
      try {
        this.stream = await provider.openStream(
          { mode: this.mode, language: this.session.language },
          this.streamEvents(generation),
        );
        break;
      } catch (error) {
        const delay = timing.providerRetryDelaysMs[attempt];
        if (!(error instanceof ProviderError) || !error.retryable || delay === undefined) throw error;
        this.metrics.errorCount++;
        this.log.warn({ kind: error.kind, reason: error.message, attempt }, 'provider connection failed, retrying');
        await sleep(delay);
      }
    }
    if (this.stream.requestId) this.metrics.providerRequestIds.push(this.stream.requestId);
    this.streamOpenedAt = Date.now();

    const lost = this.buffer.rewind();
    if (lost) this.recordGap(lost.from, lost.to);
    this.streamBaseMs = chunksToMs(this.buffer.sentThrough);
    this.awaitingReplay = false;
    this.pump();
  }

  /** Sends what is left and waits for its transcript, replaying on a new stream if this one breaks. */
  private async finishStream() {
    for (let attempt = 0; attempt < FINISH_ATTEMPTS; attempt++) {
      if (this.buffer.committed === this.buffer.nextSeq && !this.stream) return;
      if (!this.stream) await this.openStream();

      const target = this.buffer.nextSeq;
      while (this.stream && this.buffer.sentThrough < target) {
        this.pump();
        if (this.buffer.sentThrough < target) await sleep(20);
      }
      const stream = this.stream;
      if (stream) {
        this.stream = null;
        const clean = await stream.end();
        this.metrics.processingMs += Date.now() - this.streamOpenedAt;
        if (clean && !this.assembler.hasUnfinishedText) {
          this.discardInterim();
          this.buffer.commitThrough(target);
          return;
        }
      }
      this.metrics.errorCount++;
      this.log.warn({ attempt }, 'provider did not finish the transcript, replaying');
    }
    throw new ProviderError('unavailable', 'The speech engine did not finish the transcript.');
  }

  private handleStreamFailure(error: ProviderError) {
    if (!this.stream) return;
    this.stream = null;
    this.metrics.processingMs += Date.now() - this.streamOpenedAt;
    this.metrics.errorCount++;
    this.log.warn({ kind: error.kind, reason: error.message }, 'provider stream failed');
    this.enqueue(async () => {
      if (this.state !== 'RECORDING' || this.stream) return; // A queued pause or stop already dealt with it.
      if (!error.retryable) throw error;
      this.setState('RECONNECTING');
      this.send({ type: 'session.reconnecting' });
      await this.openStream();
      this.metrics.providerReconnects++;
      this.setState('RECORDING');
      this.send({ type: 'session.resumed' });
    });
  }

  private discardInterim() {
    for (const { id } of this.assembler.beginStream()) this.send({ type: 'transcript.discarded', segmentId: id });
  }

  private streamEvents(generation: number): StreamEvents {
    const ifCurrent =
      <Args extends unknown[]>(handler: (...args: Args) => void) =>
      (...args: Args) => {
        if (generation === this.streamGeneration && !this.isFinished) handler(...args);
      };
    return {
      speechStarted: ifCurrent((utterance) => {
        this.assembler.speechStarted(utterance, this.mode, Date.now());
        this.send({ type: 'speech.started' });
      }),
      speechEnded: ifCurrent((utterance) => {
        this.assembler.speechEnded(utterance, Date.now());
        this.send({ type: 'speech.ended' });
      }),
      partial: ifCurrent(({ utterance, text, language }) => {
        const segment = this.assembler.partial(utterance, text.trim(), this.mode, Date.now());
        if (!segment) return;
        const { id, seq, draft } = segment;
        this.send({ type: 'transcript.partial', segmentId: id, seq, text: draft, language });
      }),
      final: ifCurrent((result) => this.handleFinal(result)),
      modeChanged: ifCurrent((mode) => this.applyMode(mode)),
      failed: ifCurrent((error) => this.handleStreamFailure(error)),
    };
  }

  private applyMode(mode: TranscriptionMode) {
    this.mode = mode;
    this.send({ type: 'mode.changed', mode });
  }

  // --- Transcript --------------------------------------------------------------------------------

  private handleFinal(result: FinalResult) {
    const now = Date.now();
    const toRecordingTime = (ms: number | null) => (ms === null ? null : this.streamBaseMs + Math.max(0, ms));
    const startMs = toRecordingTime(result.startMs);
    const endMs = toRecordingTime(result.endMs);

    const finalized = this.assembler.finalize(result.utterance, { startMs, endMs }, this.mode, now);
    if (!finalized) return;
    const { segment, settledEndMs, duplicate } = finalized;
    if (settledEndMs !== null) this.buffer.commitThrough(msToChunks(settledEndMs));

    const text = result.text.trim().normalize('NFC');
    if (!text || duplicate) {
      this.send({ type: 'transcript.discarded', segmentId: segment.id });
      return;
    }
    this.commitSegment({
      id: segment.id,
      seq: segment.seq,
      kind: 'speech',
      mode: segment.mode,
      originalText: text,
      sourceText: sourceTextOf(segment, text),
      startMs,
      endMs: startMs !== null && endMs !== null ? Math.max(startMs, endMs) : endMs,
      language: result.language,
      firstPartialMs: segment.firstPartialMs,
      finalizationMs: segment.endedAt === null ? null : now - segment.endedAt,
    });
  }

  /** The browser is told about a segment only once it is stored, so "final" on screen means saved. */
  private commitSegment(segment: NewSegment) {
    const { committedMs, durationMs } = this.progress();
    this.writes = this.writes
      .then(async () => {
        await this.store(() => this.deps.store.appendSegment(this.id, segment, { committedMs, durationMs }));
        this.persistedSeq = msToChunks(committedMs);
        const stored: Segment = {
          id: segment.id,
          seq: segment.seq,
          kind: segment.kind,
          mode: segment.mode,
          originalText: segment.originalText,
          editedText: null,
          sourceText: segment.sourceText,
          startMs: segment.startMs,
          endMs: segment.endMs,
          language: segment.language,
        };
        this.segments.push(stored);
        this.send({ type: 'transcript.final', segment: stored });
      })
      .catch((error) => {
        this.storageError ??= error;
        this.enqueue(() => this.failWith(error));
      });
  }

  private progress() {
    return { committedMs: chunksToMs(this.buffer.committed), durationMs: chunksToMs(this.buffer.nextSeq) };
  }

  /** Runs a database write, riding out short interruptions. */
  private async store<T>(write: () => Promise<T>): Promise<T> {
    for (const delay of WRITE_RETRY_DELAYS_MS) {
      try {
        return await write();
      } catch (error) {
        this.metrics.errorCount++;
        this.log.warn({ err: error }, 'database write failed, retrying');
        await sleep(delay);
      }
    }
    try {
      return await write();
    } catch (cause) {
      throw new StorageError('Database write failed', { cause });
    }
  }

  private saveProgress() {
    if (this.state === 'CONNECTING' || this.isFinished) return;
    const progress = this.progress();
    this.writes = this.writes
      .then(async () => {
        await this.deps.store.saveProgress(this.id, progress);
        this.persistedSeq = msToChunks(progress.committedMs);
        await this.recordUsage();
        if ((await this.deps.usage.remainingGlobalMs()) === 0) this.stop('usage_limit');
      })
      // Nothing is lost: the next tick, or the next segment, writes the same values again.
      .catch((error) => this.log.warn({ err: error }, 'could not save progress'));
  }

  private async recordUsage() {
    const audioMs = this.unrecordedUsageMs;
    if (audioMs === 0) return;
    const entry = { userId: this.userId, provider: this.deps.provider.info.id, audioMs };
    this.usageEntry = await this.deps.usage.record(this.usageEntry, entry);
    this.unrecordedUsageMs -= audioMs;
  }

  // --- Ending ------------------------------------------------------------------------------------

  private async failWith(error: unknown) {
    if (error instanceof ProviderError) {
      this.log.error({ kind: error.kind, reason: error.message }, 'recording ended by the provider');
      const { code, message } = PROVIDER_FAILURES[error.kind];
      await this.fail(code, message);
    } else if (error instanceof StorageError) {
      this.log.error({ err: error.cause }, 'recording ended because it could not be stored');
      await this.fail('storage_failed', 'The transcript could not be saved.');
    } else {
      this.log.error({ err: error }, 'recording ended by an unexpected error');
      await this.fail('internal', 'Something went wrong on the server.');
    }
  }

  private async fail(code: LiveErrorCode, message: string) {
    if (this.isFinished) return;
    this.metrics.errorCount++;
    this.stream?.abort();
    this.stream = null;
    const untranscribed = this.awaitingReplay || this.assembler.hasOpenSegments || this.buffer.unsentCount > 0;
    this.discardInterim();
    if (untranscribed && this.buffer.nextSeq > this.buffer.committed) {
      this.recordGap(this.buffer.committed, this.buffer.nextSeq);
    }
    try {
      await this.writes;
      await this.finish('FAILED', this.segments.some((s) => s.kind === 'speech') ? 'interrupted' : 'failed');
    } catch (error) {
      this.log.error({ err: error }, 'could not record the failure');
      this.setState('FAILED');
      this.release();
    }
    this.sendError(code, message, true);
    this.client?.close('finished');
  }

  private async finish(state: 'COMPLETED' | 'FAILED', status: StoredStatus) {
    await Promise.all([this.writes, this.archiving]);
    await this.archive?.flush();
    const durationMs = chunksToMs(this.buffer.nextSeq);
    const committedMs = state === 'COMPLETED' ? durationMs : chunksToMs(this.buffer.committed);
    const row = await this.store(() =>
      this.deps.store.saveProgress(this.id, { committedMs, durationMs, status, mode: this.mode }),
    );
    if (row) this.session = row;
    await this.deps.store.addMetrics(this.id, this.metrics);
    await this.recordUsage();
    this.setState(state);
    this.release();
    this.log.info({ status, durationMs, segments: this.segments.length, ...this.metrics }, 'recording finished');
  }

  private release() {
    clearInterval(this.progressTimer);
    clearTimeout(this.graceTimer);
    clearTimeout(this.pauseTimer);
    this.deps.onFinished();
  }

  // --- Browser -----------------------------------------------------------------------------------

  private announce() {
    this.send({
      type: 'session.started',
      session: this.summary(),
      paused: this.state === 'PAUSED',
      nextAudioSeq: this.buffer.nextSeq,
      segments: this.segments,
      maxDurationMs: chunksToMs(this.startSeq) + this.allowanceMs,
    });
  }

  private summary() {
    return toSessionSummary({ ...this.session, mode: this.mode }, this.archive !== null);
  }

  private send(message: ServerMessage) {
    this.client?.send(message);
  }

  private sendError(code: LiveErrorCode, message: string, fatal: boolean) {
    this.send({ type: 'session.error', code, message, fatal });
  }
}

class StorageError extends Error {}

function sourceTextOf(segment: OpenSegment, finalText: string) {
  return keepsSourceText(segment.mode) && segment.draft && segment.draft !== finalText
    ? segment.draft.normalize('NFC')
    : null;
}

const PROVIDER_FAILURES: Record<ProviderErrorKind, { code: LiveErrorCode; message: string }> = {
  auth: { code: 'provider_auth', message: 'The speech engine rejected this server’s credentials.' },
  quota: { code: 'provider_quota', message: 'The speech engine account has run out of credit.' },
  rate_limited: { code: 'provider_unavailable', message: 'The speech engine is receiving too many requests.' },
  unavailable: { code: 'provider_unavailable', message: 'The speech engine could not be reached.' },
  rejected: { code: 'provider_rejected', message: 'The speech engine refused this recording’s settings.' },
};
