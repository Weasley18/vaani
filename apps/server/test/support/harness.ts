import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import {
  CHUNK_SAMPLES,
  encodeAudioFrame,
  type ClientMessage,
  type CreateSessionInput,
  type SessionDetail,
  type SessionSummary,
  type ServerMessage,
} from '@vaani/shared';
import { buildApp } from '../../src/app.ts';
import { loadEnv } from '../../src/config/env.ts';
import type { Database } from '../../src/db/client.ts';
import { createSarvamProvider } from '../../src/transcription/providers/sarvam.ts';
import type { LiveSessionTiming } from '../../src/transcription/live-session.ts';
import type { FakeSarvam } from './fake-sarvam.ts';

const FAST_TIMING: LiveSessionTiming = {
  clientGraceMs: 1_000,
  maxPauseMs: 60_000,
  progressIntervalMs: 30,
  providerRetryDelaysMs: [10, 20, 40],
};

export async function startApp(options: {
  db: Database;
  sarvam: FakeSarvam;
  env?: Record<string, string>;
  timing?: Partial<LiveSessionTiming>;
  pingIntervalMs?: number;
}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'unused',
    SARVAM_API_KEY: 'test-key',
    SARVAM_WS_URL: await options.sarvam.url(),
    GUESTS_PER_HOUR_PER_IP: '1000',
    GLOBAL_DAILY_MINUTES: '1000',
    GLOBAL_MONTHLY_MINUTES: '1000',
    ...options.env,
  });
  const app = await buildApp({
    env,
    db: options.db,
    provider: createSarvamProvider(env, options.pingIntervalMs),
    timing: { ...FAST_TIMING, ...options.timing },
    logger: process.env.TEST_LOG ? { level: process.env.TEST_LOG } : false,
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const host = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  return { app, host, guest: () => Guest.create(host) };
}

/** A visitor with their own cookie, making the same requests the web app makes. */
export class Guest {
  private readonly host: string;
  private readonly cookie: string;

  private constructor(host: string, cookie: string) {
    this.host = host;
    this.cookie = cookie;
  }

  static async create(host: string) {
    const response = await fetch(`http://${host}/api/guest`, { method: 'POST', headers: { origin: `http://${host}` } });
    if (!response.ok) throw new Error(`Guest creation failed: ${response.status}`);
    return new Guest(host, response.headers.getSetCookie()[0]!.split(';')[0]!);
  }

  request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    return fetch(`http://${this.host}${path}`, {
      method,
      headers: {
        cookie: this.cookie,
        origin: `http://${this.host}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.request(method, path, body);
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    return (await response.json()) as T;
  }

  createSession(input: CreateSessionInput = {}) {
    return this.json<SessionSummary>('POST', '/api/sessions', input);
  }

  getSession(id: string) {
    return this.json<SessionDetail>('GET', `/api/sessions/${id}`);
  }

  connect(sessionId: string, headers: Record<string, string> = {}) {
    return new Recorder(`ws://${this.host}/ws/transcription?sessionId=${sessionId}`, {
      cookie: this.cookie,
      origin: `http://${this.host}`,
      ...headers,
    });
  }

  /** Records `ms` of audio from start to finish. */
  async record(ms: number, input: CreateSessionInput = {}) {
    const session = await this.createSession(input);
    const recorder = this.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, ms);
    recorder.send({ type: 'session.stop' });
    await recorder.waitFor('session.completed');
    return this.getSession(session.id);
  }
}

/** The browser's side of the live connection. */
export class Recorder {
  readonly messages: ServerMessage[] = [];
  readonly closed: Promise<number>;
  private readonly socket: WebSocket;
  private readonly listeners = new Set<() => void>();

  constructor(url: string, headers: Record<string, string>) {
    this.socket = new WebSocket(url, { headers });
    this.socket.on('message', (data) => {
      this.messages.push(JSON.parse(data.toString()) as ServerMessage);
      for (const listener of this.listeners) listener();
    });
    this.socket.on('error', () => {});
    this.closed = new Promise((resolve) => this.socket.on('close', resolve));
  }

  send(message: ClientMessage) {
    this.socket.send(JSON.stringify(message));
  }

  sendRaw(data: string | Uint8Array) {
    this.socket.send(data);
  }

  /** Sends the chunks covering [fromMs, toMs) of the recording. */
  sendAudio(fromMs: number, toMs: number) {
    for (let seq = fromMs / 100; seq < toMs / 100; seq++) this.socket.send(encodeAudioFrame(seq, markedChunk(seq)));
  }

  drop() {
    this.socket.terminate();
  }

  ofType<T extends ServerMessage['type']>(type: T) {
    return this.messages.filter((message): message is Extract<ServerMessage, { type: T }> => message.type === type);
  }

  /** Resolves with the first message of this type that matches, including ones already received. */
  async waitFor<T extends ServerMessage['type']>(
    type: T,
    matches: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true,
  ) {
    const find = () => this.ofType(type).find(matches);
    const existing = find();
    if (existing) return existing;
    return new Promise<Extract<ServerMessage, { type: T }>>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.listeners.delete(check);
        reject(new Error(`No ${type}. Received: ${this.messages.map((message) => message.type).join(', ')}`));
      }, 5_000);
      const check = () => {
        const found = find();
        if (!found) return;
        clearTimeout(timeout);
        this.listeners.delete(check);
        resolve(found);
      };
      this.listeners.add(check);
    });
  }
}

/** Silence whose first sample says which chunk it is, so FakeSarvam can follow its script through replays. */
function markedChunk(seq: number) {
  const pcm = new Int16Array(CHUNK_SAMPLES);
  pcm[0] = seq + 1;
  return pcm;
}
