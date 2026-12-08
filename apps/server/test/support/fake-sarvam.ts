import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';

const BYTES_PER_MS = 32;

/** Something said at a fixed position in the recording, whichever connection that audio arrives on. */
export interface ScriptedUtterance {
  startMs: number;
  endMs: number;
  partials: string[];
  final: string;
  language?: string;
}

export interface Fault {
  /** Drop the connection once this much audio has arrived on it. */
  dropAfterMs?: number;
  /** Refuse the connection with this error, the way the real API does. */
  reject?: { code: string; status_code: number; closeCode: number };
  /** Go silent after this much audio but keep the connection open, like a network that has gone away. */
  stallAfterMs?: number;
}

/**
 * Speaks the wire protocol of Sarvam's /speech-to-text-realtime/ws, so tests exercise the real provider
 * code. It also copies what the live API was seen to do beyond its documentation: partials come in
 * bursts that rebuild the sentence word by word, and the socket stays open after session.end.
 *
 * Everything it says is triggered by how much audio it has been sent, never by a clock.
 *
 * Test audio is silence whose first sample carries its position in the recording (see `markedChunk`),
 * which is how a replay on a new connection finds its place in the script. Real audio has no marker
 * and is taken to follow on from what came before.
 */
export class FakeSarvam {
  readonly connections: URL[] = [];
  readonly apiKeys: Array<string | undefined> = [];
  audioMs = 0;
  private readonly server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  private readonly script: ScriptedUtterance[];
  private readonly faults: Fault[];

  /** Faults apply to the first, second, ... connection. */
  constructor(script: ScriptedUtterance[], faults: Fault[] = []) {
    this.script = script;
    this.faults = faults;
    this.server.on('connection', (socket, request) => {
      const url = new URL(request.url ?? '/', 'ws://fake');
      this.apiKeys.push(request.headers['api-subscription-key'] as string | undefined);
      const fault = this.faults[this.connections.length] ?? {};
      this.connections.push(url);
      this.serve(socket, url, fault);
    });
  }

  async url() {
    if (!this.server.address()) await once(this.server, 'listening');
    return `ws://127.0.0.1:${(this.server.address() as AddressInfo).port}/speech-to-text-realtime/ws`;
  }

  async close() {
    for (const client of this.server.clients) client.terminate();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private serve(socket: WebSocket, url: URL, fault: Fault) {
    const emit = (payload: object) => socket.send(JSON.stringify(payload));
    if (fault.reject) {
      const { closeCode, ...error } = fault.reject;
      emit({ event: 'error', message: 'rejected by test', is_fatal: true, ...error });
      socket.close(closeCode);
      return;
    }

    const utterances = new Map<ScriptedUtterance, { index: number; partialsSent: number; startMs: number }>();
    const finished = new Set<ScriptedUtterance>();
    const detected = (utterance: ScriptedUtterance) =>
      url.searchParams.get('language_code') === 'auto' ? { language: utterance.language ?? 'hi-IN' } : {};
    const requestId = `fake-${this.connections.length}`;
    let receivedMs = 0;
    let baseMs: number | null = null;

    const finalize = (utterance: ScriptedUtterance) => {
      const open = utterances.get(utterance)!;
      finished.add(utterance);
      emit({
        event: 'transcript.final',
        utterance_idx: open.index,
        text: utterance.final,
        ...detected(utterance),
        start_s: open.startMs / 1000,
        end_s: Math.min(receivedMs, utterance.endMs - baseMs!) / 1000,
      });
    };

    emit({ event: 'session.begin', request_id: requestId, config: Object.fromEntries(url.searchParams) });
    socket.on('message', (raw) => {
      if (fault.stallAfterMs !== undefined && receivedMs >= fault.stallAfterMs) return;
      const message = JSON.parse(raw.toString()) as { event: string; audio?: string; mode?: string };
      if (message.event === 'ping') emit({ event: 'pong' });
      if (message.event === 'config.update') {
        emit({ event: 'config.updated', applied: [`mode=${message.mode} (pending: applies next boundary)`] });
      }
      if (message.event === 'end') {
        for (const utterance of utterances.keys()) if (!finished.has(utterance)) finalize(utterance);
        emit({
          event: 'session.end',
          request_id: requestId,
          total_utterances: utterances.size,
          audio_duration_s: receivedMs / 1000,
        });
      }
      if (message.event !== 'audio_input') return;

      const pcm = Buffer.from(message.audio!, 'base64');
      const chunkMs = pcm.length / BYTES_PER_MS;
      const marker = pcm.subarray(2).every((byte) => byte === 0) ? pcm.readUInt16LE(0) : 0;
      const position = marker > 0 ? (marker - 1) * chunkMs : (baseMs ?? 0) + receivedMs;
      baseMs ??= position;
      receivedMs += chunkMs;
      this.audioMs += chunkMs;

      const now = position + chunkMs;
      for (const utterance of this.script) {
        if (finished.has(utterance) || now <= utterance.startMs || baseMs >= utterance.endMs) continue;
        let open = utterances.get(utterance);
        if (!open) {
          open = { index: utterances.size, partialsSent: 0, startMs: Math.max(0, utterance.startMs - baseMs) };
          utterances.set(utterance, open);
          emit({ event: 'vad.speech_start', utterance_idx: open.index, confidence: 0.9 });
        }
        const spoken = (now - utterance.startMs) / (utterance.endMs - utterance.startMs);
        while (
          open.partialsSent < utterance.partials.length &&
          spoken >= (open.partialsSent + 1) / (utterance.partials.length + 1)
        ) {
          const words = utterance.partials[open.partialsSent++]!.split(' ');
          for (let count = 1; count <= words.length; count++) {
            const text = words.slice(0, count).join(' ');
            emit({ event: 'transcript.partial', utterance_idx: open.index, text, ...detected(utterance) });
          }
        }
        if (now >= utterance.endMs) {
          emit({ event: 'vad.speech_end', utterance_idx: open.index, confidence: 0.9 });
          finalize(utterance);
        }
      }
      if (fault.dropAfterMs !== undefined && receivedMs >= fault.dropAfterMs) socket.terminate();
    });
  }
}
