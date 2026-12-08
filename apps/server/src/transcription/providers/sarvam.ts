import { WebSocket } from 'ws';
import type { TranscriptionMode } from '@vaani/shared';
import type { Env } from '../../config/env.ts';
import { errorFromClose, errorFromMessage, parseSarvamMessage } from './sarvam-messages.ts';
import {
  ProviderError,
  type ProviderStream,
  type StreamEvents,
  type StreamOptions,
  type TranscriptionProvider,
} from './types.ts';

const OPEN_TIMEOUT_MS = 8_000;
const END_TIMEOUT_MS = 8_000;
/**
 * Pings keep the connection open while nothing is said, since Sarvam drops it after 60 s without traffic. They
 * also show when it has died without being closed, which otherwise goes unnoticed for minutes.
 */
const PING_INTERVAL_MS = 4_000;
const MISSED_PINGS = 3;
/**
 * About once a second, Sarvam sends the sentence so far as a burst of partials a few milliseconds apart,
 * growing word by word from near the beginning. Shown as they arrive, the text would shrink and regrow
 * every second, so only the last partial of a burst is passed on.
 */
const PARTIAL_BURST_GAP_MS = 40;

interface SarvamConfig {
  apiKey: string;
  url: string;
  model: string;
  pingIntervalMs: number;
}

/** Returns null without an API key: the app still runs, but cannot record. */
export function createSarvamProvider(
  env: Pick<Env, 'SARVAM_API_KEY' | 'SARVAM_WS_URL' | 'SARVAM_MODEL'>,
  pingIntervalMs = PING_INTERVAL_MS,
): TranscriptionProvider | null {
  if (!env.SARVAM_API_KEY) return null;
  const config = {
    apiKey: env.SARVAM_API_KEY,
    url: env.SARVAM_WS_URL,
    model: env.SARVAM_MODEL,
    pingIntervalMs,
  };
  return {
    name: 'sarvam',
    model: config.model,
    openStream: (options, events) => SarvamStream.open(config, options, events),
  };
}

class SarvamStream implements ProviderStream {
  requestId: string | null = null;
  private readonly socket: WebSocket;
  private readonly events: StreamEvents;
  private readonly pingTimer: NodeJS.Timeout;
  private unansweredPings = 0;
  private latestPartial: Parameters<StreamEvents['partial']>[0] | null = null;
  private partialTimer: NodeJS.Timeout | undefined;
  private pendingMode: TranscriptionMode | null = null;
  private fatalError: ProviderError | null = null;
  private finishedCleanly = false;
  private released = false;

  static open(config: SarvamConfig, options: StreamOptions, events: StreamEvents): Promise<SarvamStream> {
    const url = new URL(config.url);
    url.search = new URLSearchParams({
      model: config.model,
      language_code: options.language,
      mode: options.mode,
      stream_type: 'balanced',
      endpointing: 'vad',
      encoding: 'linear16',
      sample_rate: '16000',
      return_timestamps: 'true',
    }).toString();

    const socket = new WebSocket(url, {
      headers: { 'Api-Subscription-Key': config.apiKey },
      handshakeTimeout: OPEN_TIMEOUT_MS,
      perMessageDeflate: false,
    });
    const stream = new SarvamStream(socket, events, config.pingIntervalMs);
    return stream.waitUntilReady();
  }

  private constructor(socket: WebSocket, events: StreamEvents, pingIntervalMs: number) {
    this.socket = socket;
    this.events = events;
    this.pingTimer = setInterval(() => this.ping(), pingIntervalMs);
    socket.on('message', (data) => this.handleMessage(data.toString()));
    // 'error' is always followed by 'close', which is where failures are reported.
    socket.on('error', (error) => {
      this.fatalError ??= new ProviderError('unavailable', error.message);
    });
    socket.on('close', (code, reason) => this.handleClose(code, reason.toString()));
  }

  get queuedBytes() {
    return this.socket.bufferedAmount;
  }

  send(pcm: Uint8Array) {
    const audio = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64');
    this.sendJson({ event: 'audio_input', audio });
  }

  setMode(mode: TranscriptionMode) {
    this.pendingMode = mode;
    this.sendJson({ event: 'config.update', mode });
  }

  end(): Promise<boolean> {
    this.released = true;
    if (this.socket.readyState !== WebSocket.OPEN) return Promise.resolve(this.finishedCleanly);
    return new Promise((resolve) => {
      const timeout = setTimeout(() => this.socket.terminate(), END_TIMEOUT_MS);
      this.socket.once('close', () => {
        clearTimeout(timeout);
        resolve(this.finishedCleanly);
      });
      this.sendJson({ event: 'end' });
    });
  }

  abort() {
    this.released = true;
    this.socket.terminate();
  }

  private waitUntilReady(): Promise<this> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.fatalError ??= new ProviderError('unavailable', 'Timed out waiting for the session to begin');
        this.socket.terminate();
      }, OPEN_TIMEOUT_MS);
      const onClose = (code: number, reason: Buffer) => {
        clearTimeout(timeout);
        reject(this.fatalError ?? errorFromClose(code, reason.toString()));
      };
      this.socket.once('close', onClose);
      this.onReady = () => {
        clearTimeout(timeout);
        this.socket.off('close', onClose);
        this.onReady = null;
        resolve(this);
      };
    });
  }

  private onReady: (() => void) | null = null;

  private ping() {
    if (this.socket.readyState !== WebSocket.OPEN) return;
    if (this.unansweredPings++ < MISSED_PINGS) return this.sendJson({ event: 'ping' });
    this.fatalError ??= new ProviderError('unavailable', 'The connection stopped responding');
    this.socket.terminate();
  }

  private handleMessage(raw: string) {
    this.unansweredPings = 0;
    const message = parseSarvamMessage(raw);
    switch (message?.event) {
      case 'session.begin':
        this.requestId = message.request_id;
        this.onReady?.();
        break;
      case 'vad.speech_start':
        this.events.speechStarted(message.utterance_idx);
        break;
      case 'vad.speech_end':
        this.events.speechEnded(message.utterance_idx);
        break;
      case 'transcript.partial':
        this.latestPartial = {
          utterance: message.utterance_idx,
          text: message.text,
          language: message.language ?? null,
        };
        clearTimeout(this.partialTimer);
        this.partialTimer = setTimeout(() => this.flushPartial(), PARTIAL_BURST_GAP_MS);
        break;
      case 'transcript.final':
        this.flushPartial();
        this.events.final({
          utterance: message.utterance_idx,
          text: message.text,
          language: message.language ?? null,
          startMs: message.start_s == null ? null : Math.round(message.start_s * 1000),
          endMs: message.end_s == null ? null : Math.round(message.end_s * 1000),
        });
        break;
      case 'config.updated':
        // Entries look like "mode=translate (pending: applies next boundary)", not just "mode" as documented.
        if (this.pendingMode && message.applied.some((entry) => entry.startsWith('mode'))) {
          this.events.modeChanged(this.pendingMode);
          this.pendingMode = null;
        }
        break;
      case 'session.end':
        // The documentation says the server closes the connection now. It does not.
        this.finishedCleanly = true;
        this.socket.close();
        break;
      case 'error':
        if (message.is_fatal) this.fatalError = errorFromMessage(message);
        break;
    }
  }

  private flushPartial() {
    clearTimeout(this.partialTimer);
    if (this.latestPartial) this.events.partial(this.latestPartial);
    this.latestPartial = null;
  }

  private handleClose(code: number, reason: string) {
    clearInterval(this.pingTimer);
    clearTimeout(this.partialTimer);
    const neverReady = this.onReady !== null;
    if (this.released || neverReady) return;
    this.released = true;
    this.events.failed(this.fatalError ?? errorFromClose(code, reason));
  }

  private sendJson(payload: object) {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(payload));
  }
}
