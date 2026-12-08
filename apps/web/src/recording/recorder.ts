import {
  CLOSE_CODES,
  canTransition,
  chunksToMs,
  isLive,
  transition,
  type ClientMessage,
  type CreateSessionInput,
  type LiveErrorCode,
  type ServerMessage,
  type SessionState,
  type SessionSummary,
  type StopReason,
  type TranscriptionMode,
} from '@vaani/shared';
import { ApiError, api } from '../lib/api.ts';
import { LevelHistory } from './levels.ts';
import { Microphone, MicrophoneError, type MicrophoneProblem } from './microphone.ts';
import { Outbox } from './outbox.ts';
import { EMPTY_TRANSCRIPT, updateTranscript, type LiveTranscript } from './transcript.ts';

/** One minute, the same as the server keeps. */
const OUTBOX_CHUNKS = 600;
/** Two seconds of audio waiting in the socket. Beyond that it is better kept where it can be resent. */
const SOCKET_HIGH_WATER_BYTES = 64_000;
const PING_INTERVAL_MS = 4_000;
const SILENT_CONNECTION_MS = 10_000;
const RECONNECT_BASE_MS = 500;
const RECONNECT_MAX_MS = 8_000;
/** The server accepts a returning recording for about this long. */
const RECONNECT_LIMIT_MS = 120_000;

export type RecorderError =
  | { source: 'microphone'; problem: MicrophoneProblem }
  | { source: 'server'; code: LiveErrorCode | 'connection_lost' | 'replaced' | (string & {}); message: string };

export interface RecorderSnapshot {
  state: SessionState;
  session: SessionSummary | null;
  transcript: LiveTranscript;
  mode: TranscriptionMode;
  /** Chosen mid-recording; applies once the engine confirms it. */
  pendingMode: TranscriptionMode | null;
  /** What the user asked for, which the connection may not have caught up with yet. */
  intent: 'recording' | 'paused' | 'stopped';
  speaking: boolean;
  /** Which link is down while RECONNECTING. */
  outage: 'network' | 'engine' | null;
  roundTripMs: number | null;
  maxDurationMs: number | null;
  error: RecorderError | null;
  endReason: StopReason | null;
}

const INITIAL: RecorderSnapshot = {
  state: 'IDLE',
  session: null,
  transcript: EMPTY_TRANSCRIPT,
  mode: 'codemix',
  pendingMode: null,
  intent: 'stopped',
  speaking: false,
  outage: null,
  roundTripMs: null,
  maxDurationMs: null,
  error: null,
  endReason: null,
};

/**
 * Runs one recording at a time: microphone, outgoing audio, connection and live transcript.
 *
 * The connection can disappear and return at any point. Rather than tracking which commands were lost,
 * the recorder remembers what the user wants (`intent`) and, on every (re)connect, sends whatever the
 * server needs to get there.
 */
export class Recorder {
  readonly levels = new LevelHistory();
  private snapshot = INITIAL;
  private readonly subscribers = new Set<() => void>();
  private microphone: Microphone | null = null;
  private actions: Promise<void> = Promise.resolve();
  private outbox = new Outbox(OUTBOX_CHUNKS);

  private socket: WebSocket | null = null;
  /** The server has told us where to continue from, so audio may be sent. */
  private ready = false;
  private lastMessageAt = 0;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retries = 0;
  private disconnectedAt: number | null = null;

  constructor() {
    window.addEventListener('online', () => {
      if (this.disconnectedAt !== null) this.connect();
    });
    window.addEventListener('offline', () => {
      if (this.socket) this.handleDisconnect();
    });
    window.addEventListener('beforeunload', (event) => {
      if (isLive(this.snapshot.state)) event.preventDefault();
    });
  }

  readonly subscribe = (listener: () => void) => {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  };

  readonly getSnapshot = () => this.snapshot;

  /** Length of the recording in audio, which excludes pauses. */
  get elapsedMs() {
    return chunksToMs(this.outbox.recorded);
  }

  async start(input: CreateSessionInput & { mode: TranscriptionMode }) {
    if (isLive(this.snapshot.state)) return;
    this.outbox = new Outbox(OUTBOX_CHUNKS);
    this.levels.clear();
    this.update({
      ...INITIAL,
      state: transition(this.snapshot.state, 'CONNECTING'),
      mode: input.mode,
      intent: 'recording',
    });
    try {
      // The microphone goes first: without permission there is nothing to save.
      await this.openMicrophone();
      const session = await api.createSession(input);
      this.update({ session });
      this.connect();
    } catch (error) {
      await this.closeMicrophone();
      if (error instanceof MicrophoneError) {
        this.update({ state: 'IDLE', intent: 'stopped', error: { source: 'microphone', problem: error.problem } });
      } else if (error instanceof ApiError) {
        this.fail({ source: 'server', code: error.code, message: error.message });
      } else {
        throw error;
      }
    }
  }

  pause() {
    return this.inOrder(async () => {
      const { state, intent } = this.snapshot;
      if (intent !== 'recording' || (state !== 'RECORDING' && state !== 'RECONNECTING')) return;
      this.update({ intent: 'paused', speaking: false });
      if (state === 'RECORDING') this.moveTo('PAUSED');
      await this.closeMicrophone();
      this.pump(Infinity);
      this.command({ type: 'session.pause' });
    });
  }

  resume() {
    return this.inOrder(async () => {
      const { state, intent } = this.snapshot;
      if (intent !== 'paused' || (state !== 'PAUSED' && state !== 'RECONNECTING')) return;
      try {
        await this.openMicrophone();
      } catch (error) {
        if (!(error instanceof MicrophoneError)) throw error;
        this.update({ error: { source: 'microphone', problem: error.problem } });
        return;
      }
      this.update({ intent: 'recording', error: null });
      if (this.snapshot.state === 'PAUSED') this.moveTo('RECORDING');
      this.command({ type: 'session.resume' });
    });
  }

  stop() {
    return this.inOrder(async () => {
      const { state, intent, session } = this.snapshot;
      if (!session || intent === 'stopped' || !canTransition(state, 'FINALIZING')) return;
      this.update({ intent: 'stopped', speaking: false });
      this.moveTo('FINALIZING');
      await this.closeMicrophone();
      this.pump(Infinity);
      this.command({ type: 'session.stop' });
    });
  }

  setMode(mode: TranscriptionMode) {
    this.update({ pendingMode: mode === this.snapshot.mode ? null : mode });
    this.command({ type: 'mode.set', mode });
  }

  /** Clears a finished recording from the studio. The stored transcript is not affected. */
  reset() {
    if (isLive(this.snapshot.state)) return;
    this.levels.clear();
    this.outbox = new Outbox(OUTBOX_CHUNKS);
    this.update({ ...INITIAL, mode: this.snapshot.mode });
  }

  renamed(session: SessionSummary) {
    if (session.id === this.snapshot.session?.id) this.update({ session });
  }

  /** Opening and closing the microphone takes a moment; a quick pause and resume must not overtake each other. */
  private inOrder(action: () => Promise<void>) {
    const result = this.actions.then(action);
    this.actions = result.catch(() => {});
    return result;
  }

  // --- Microphone --------------------------------------------------------------------------------

  private async openMicrophone() {
    this.microphone = await Microphone.open({
      chunk: ({ pcm, levels }) => {
        this.outbox.append(pcm);
        this.levels.push(levels);
        this.pump();
      },
      lost: () => {
        void this.pause();
        this.update({ error: { source: 'microphone', problem: 'missing' } });
      },
    });
  }

  private async closeMicrophone() {
    const microphone = this.microphone;
    this.microphone = null;
    await microphone?.close();
  }

  // --- Connection --------------------------------------------------------------------------------

  private connect() {
    clearTimeout(this.retryTimer);
    this.dropSocket();
    const url = new URL('/ws/transcription', location.href);
    url.protocol = url.protocol.replace('http', 'ws');
    url.searchParams.set('sessionId', this.snapshot.session!.id);

    const socket = new WebSocket(url);
    this.socket = socket;
    this.lastMessageAt = Date.now();
    socket.onmessage = (event) => {
      this.lastMessageAt = Date.now();
      this.handleMessage(JSON.parse(event.data as string) as ServerMessage);
    };
    socket.onclose = (event) => this.handleClose(event.code);
    this.pingTimer = setInterval(() => {
      // A dead link can look open for minutes, so silence is treated as a disconnect.
      if (Date.now() - this.lastMessageAt > SILENT_CONNECTION_MS) this.handleDisconnect();
      else this.command({ type: 'ping', sentAt: performance.now() });
    }, PING_INTERVAL_MS);
  }

  private handleClose(code: number) {
    if (code === CLOSE_CODES.replaced) {
      this.fail({ source: 'server', code: 'replaced', message: 'This recording continued in another window.' });
    } else if (code === CLOSE_CODES.unauthorized) {
      this.fail({ source: 'server', code: 'unauthorized', message: 'Your guest session has expired. Reload the page.' });
    } else if (isLive(this.snapshot.state)) {
      this.handleDisconnect();
    } else {
      this.dropSocket();
    }
  }

  private handleDisconnect() {
    this.dropSocket();
    this.disconnectedAt ??= Date.now();
    if (Date.now() - this.disconnectedAt > RECONNECT_LIMIT_MS) {
      this.fail({ source: 'server', code: 'connection_lost', message: 'The connection did not come back.' });
      return;
    }
    if (canTransition(this.snapshot.state, 'RECONNECTING')) this.moveTo('RECONNECTING');
    this.update({ outage: 'network', speaking: false, roundTripMs: null });
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** this.retries++);
    this.retryTimer = setTimeout(() => this.connect(), delay * (0.5 + Math.random() / 2));
  }

  private dropSocket() {
    clearInterval(this.pingTimer);
    this.ready = false;
    if (!this.socket) return;
    this.socket.onmessage = null;
    this.socket.onclose = null;
    this.socket.close();
    this.socket = null;
  }

  private command(message: ClientMessage) {
    const canSend = this.socket?.readyState === WebSocket.OPEN && (this.ready || message.type === 'ping');
    if (canSend) this.socket!.send(JSON.stringify(message));
  }

  private pump(highWater = SOCKET_HIGH_WATER_BYTES) {
    if (!this.ready || this.socket?.readyState !== WebSocket.OPEN) return;
    while (this.socket.bufferedAmount < highWater) {
      const frame = this.outbox.takeUnsent();
      if (!frame) return;
      this.socket.send(frame);
    }
  }

  // --- Server events -----------------------------------------------------------------------------

  private handleMessage(message: ServerMessage) {
    const transcript = updateTranscript(this.snapshot.transcript, message);
    if (transcript !== this.snapshot.transcript) this.update({ transcript });

    switch (message.type) {
      case 'session.started':
        this.handleStarted(message);
        break;
      case 'audio.received':
        this.outbox.forgetBefore(message.committed);
        break;
      case 'speech.started':
        this.update({ speaking: this.snapshot.intent === 'recording' });
        break;
      case 'speech.ended':
        this.update({ speaking: false });
        break;
      case 'mode.changed':
        this.update({ mode: message.mode, pendingMode: null });
        break;
      case 'session.reconnecting':
        if (canTransition(this.snapshot.state, 'RECONNECTING')) this.moveTo('RECONNECTING');
        this.update({ outage: 'engine', speaking: false });
        break;
      case 'session.resumed':
        this.settle();
        break;
      case 'session.finalizing':
        // The server can end a recording on its own, for example when it reaches the maximum length.
        this.update({ intent: 'stopped', endReason: message.reason });
        if (canTransition(this.snapshot.state, 'FINALIZING')) this.moveTo('FINALIZING');
        void this.closeMicrophone();
        break;
      case 'session.completed':
        if (canTransition(this.snapshot.state, 'FINALIZING')) this.moveTo('FINALIZING');
        this.moveTo('COMPLETED');
        this.update({ session: message.session, endReason: message.reason, outage: null });
        void this.closeMicrophone();
        break;
      case 'session.error':
        if (message.fatal) this.fail({ source: 'server', code: message.code, message: message.message });
        break;
      case 'pong':
        this.update({ roundTripMs: Math.round(performance.now() - message.sentAt) });
        break;
    }
  }

  private handleStarted(message: Extract<ServerMessage, { type: 'session.started' }>) {
    this.ready = true;
    this.retries = 0;
    this.disconnectedAt = null;
    this.update({ session: message.session, mode: message.session.mode, maxDurationMs: message.maxDurationMs });
    this.outbox.resendFrom(message.nextAudioSeq);

    const { intent, pendingMode } = this.snapshot;
    if (message.paused && intent !== 'paused') this.command({ type: 'session.resume' });
    this.pump(intent === 'recording' ? undefined : Infinity);
    if (pendingMode) this.command({ type: 'mode.set', mode: pendingMode });
    if (!message.paused && intent === 'paused') this.command({ type: 'session.pause' });
    if (intent === 'stopped') this.command({ type: 'session.stop' });
    this.settle();
  }

  /** Everything is connected again, so the visible state can follow the user's intent. */
  private settle() {
    this.update({ outage: null });
    if (this.snapshot.state !== 'CONNECTING' && this.snapshot.state !== 'RECONNECTING') return;
    this.moveTo(this.snapshot.intent === 'paused' ? 'PAUSED' : 'RECORDING');
  }

  // --- State -------------------------------------------------------------------------------------

  private fail(error: RecorderError) {
    clearTimeout(this.retryTimer);
    this.disconnectedAt = null;
    this.retries = 0;
    this.dropSocket();
    void this.closeMicrophone();
    if (canTransition(this.snapshot.state, 'FAILED')) this.moveTo('FAILED');
    this.update({ error, intent: 'stopped', speaking: false, outage: null });
  }

  private moveTo(state: SessionState) {
    if (state !== this.snapshot.state) this.update({ state: transition(this.snapshot.state, state) });
  }

  private update(change: Partial<RecorderSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of this.subscribers) listener();
  }
}
