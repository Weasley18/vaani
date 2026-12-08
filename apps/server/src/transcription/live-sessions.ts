import type { FastifyBaseLogger } from 'fastify';
import { msToChunks, type LiveErrorCode, type ProviderId } from '@vaani/shared';
import type { Usage } from '../metrics/usage.ts';
import type { AudioStore } from '../sessions/audio-store.ts';
import { toSessionSummary } from '../sessions/mappers.ts';
import type { RecordingStore } from '../sessions/recording-store.ts';
import { LiveSession, type ClientConnection, type LiveSessionTiming } from './live-session.ts';
import type { TranscriptionProvider } from './providers/types.ts';

/** A dropped recording can be picked up again for this long, e.g. across a server restart. */
const RESUMABLE_MS = 2 * 60_000;

export class ConnectionRefused extends Error {
  readonly code: LiveErrorCode;

  constructor(code: LiveErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

interface Options {
  providers: Map<ProviderId, TranscriptionProvider>;
  store: RecordingStore;
  audioStore: AudioStore;
  usage: Usage;
  log: FastifyBaseLogger;
  timing: LiveSessionTiming;
  maxSessions: number;
  maxRecordingMs: number;
}

/** The recordings running in this process, and the rules for starting another one. */
export class LiveSessions {
  private readonly active = new Map<string, LiveSession>();
  private readonly connecting = new Set<string>();
  private readonly options: Options;
  private closing = false;

  constructor(options: Options) {
    this.options = options;
  }

  get count() {
    return this.active.size;
  }

  has(sessionId: string) {
    return this.active.has(sessionId);
  }

  /** Joins a running recording or starts the stored one. Returns null if there is nothing to record to. */
  async connect(sessionId: string, userId: string, client: ClientConnection): Promise<LiveSession | null> {
    const running = this.active.get(sessionId);
    if (running && running.userId === userId) {
      running.reattach(client);
      return running;
    }
    if (this.closing) {
      client.close('restarting');
      return null;
    }
    if (this.connecting.has(userId)) {
      throw new ConnectionRefused('already_recording', 'A recording is already being started.');
    }
    this.connecting.add(userId);
    try {
      return await this.startStored(sessionId, userId, client);
    } finally {
      this.connecting.delete(userId);
    }
  }

  async shutdown() {
    this.closing = true;
    await Promise.all(Array.from(this.active.values(), (session) => session.stop('shutdown')));
  }

  private async startStored(sessionId: string, userId: string, client: ClientConnection) {
    const { store, providers, usage, maxRecordingMs, maxSessions } = this.options;
    const stored = await store.load(sessionId, userId);
    if (!stored) throw new ConnectionRefused('session_not_found', 'This recording does not exist.');

    const { session } = stored;
    if (session.status === 'completed') {
      client.send({ type: 'session.completed', session: toSessionSummary(session, session.keepAudio), reason: 'user' });
      client.close('finished');
      return null;
    }
    const resumable =
      session.status === 'interrupted' && Date.now() - session.updatedAt.getTime() < RESUMABLE_MS;
    if (session.status !== 'created' && !resumable) {
      throw new ConnectionRefused('session_not_resumable', 'This recording has already ended.');
    }
    const provider = providers.get(session.provider);
    if (!provider) throw new ConnectionRefused('provider_unavailable', 'This speech engine is not available.');

    for (const other of this.active.values()) {
      if (other.userId !== userId) continue;
      if (other.hasClient) {
        throw new ConnectionRefused('already_recording', 'You are already recording in another tab.');
      }
      // Left behind by a page reload. Let it finish in the background.
      void other.stop('client_lost');
    }
    if (this.active.size + this.connecting.size > maxSessions) {
      throw new ConnectionRefused('server_busy', 'All recording slots are in use. Try again in a few minutes.');
    }

    const quotaMs = await usage.remainingForUser(userId);
    const lengthMs = maxRecordingMs - session.committedMs;
    const allowanceMs = Math.min(quotaMs, lengthMs);
    if (msToChunks(allowanceMs) <= 0) {
      throw new ConnectionRefused('usage_limit', 'Today’s recording allowance has been used up.');
    }

    const live = new LiveSession(
      stored,
      { allowanceMs, reason: quotaMs < lengthMs ? 'usage_limit' : 'max_duration' },
      { ...this.options, provider, onFinished: () => this.active.delete(sessionId) },
    );
    this.active.set(sessionId, live);
    live.start(client);
    return live;
  }
}
