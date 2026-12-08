import type { FastifyInstance } from 'fastify';
import type { RawData, WebSocket } from 'ws';
import { z } from 'zod';
import { CLOSE_CODES, decodeAudioFrame, type ServerMessage } from '@vaani/shared';
import { clientMessageSchema } from '@vaani/shared/schemas';
import { authenticate } from '../plugins/guest-auth.ts';
import type { Database } from '../db/client.ts';
import type { LiveSession } from '../transcription/live-session.ts';
import { ConnectionRefused, type LiveSessions } from '../transcription/live-sessions.ts';

const HEARTBEAT_MS = 10_000;
/** The browser sends a ping every few seconds and little else, so this is far above normal use. */
const MAX_CONTROL_MESSAGES_PER_HEARTBEAT = 60;
/** A browser this far behind is not reading. Dropping it triggers its normal reconnect. */
const MAX_CLIENT_BACKLOG_BYTES = 1_000_000;

const querySchema = z.object({ sessionId: z.uuid() });

export function registerGateway(app: FastifyInstance, deps: { db: Database; liveSessions: LiveSessions }) {
  app.get(
    '/ws/transcription',
    { websocket: true, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (socket, request) => {
      let live: LiveSession | null = null;
      let alive = true;
      let controlMessages = 0;

      const send = (message: ServerMessage) => {
        if (socket.readyState !== socket.OPEN) return;
        if (socket.bufferedAmount > MAX_CLIENT_BACKLOG_BYTES) socket.terminate();
        else socket.send(JSON.stringify(message));
      };
      const client = {
        send,
        close(reason: 'finished' | 'replaced' | 'restarting') {
          const code = { finished: CLOSE_CODES.normal, replaced: CLOSE_CODES.replaced, restarting: 1012 }[reason];
          socket.close(code, reason);
        },
      };
      const reject = (message: string) => {
        send({ type: 'session.error', code: 'invalid_message', message, fatal: true });
        socket.close(CLOSE_CODES.rejected, 'invalid message');
      };

      const heartbeat = setInterval(() => {
        if (!alive) return socket.terminate();
        alive = false;
        controlMessages = 0;
        socket.ping();
      }, HEARTBEAT_MS);
      socket.on('pong', () => (alive = true));
      socket.on('close', () => {
        clearInterval(heartbeat);
        live?.detach(client);
      });
      socket.on('error', (error) => request.log.debug({ err: error }, 'browser socket error'));

      socket.on('message', (data, isBinary) => {
        alive = true;
        if (isBinary) {
          const frame = decodeAudioFrame(toBytes(data));
          if (!frame) return reject('Unexpected audio frame size.');
          live?.acceptAudio(frame.seq, frame.pcm);
          return;
        }
        if (++controlMessages > MAX_CONTROL_MESSAGES_PER_HEARTBEAT) return reject('Too many messages.');
        const message = parseClientMessage(data);
        if (!message) return reject('Unexpected message.');
        switch (message.type) {
          case 'ping':
            return send({ type: 'pong', sentAt: message.sentAt });
          case 'session.pause':
            return live?.pause();
          case 'session.resume':
            return live?.resume();
          case 'session.stop':
            return void live?.stop('user');
          case 'mode.set':
            return live?.setMode(message.mode);
        }
      });

      const query = querySchema.safeParse(request.query);
      const userId = await authenticate(deps.db, request);
      if (!userId) return socket.close(CLOSE_CODES.unauthorized, 'not signed in');
      if (!query.success) return reject('A valid sessionId is required.');

      try {
        live = await deps.liveSessions.connect(query.data.sessionId, userId, client);
        if (hasClosed(socket)) live?.detach(client);
      } catch (error) {
        const refusal =
          error instanceof ConnectionRefused
            ? error
            : new ConnectionRefused('internal', 'Something went wrong on the server.');
        if (refusal !== error) request.log.error({ err: error }, 'could not start recording');
        send({ type: 'session.error', code: refusal.code, message: refusal.message, fatal: true });
        socket.close(CLOSE_CODES.rejected, refusal.code);
      }
    },
  );
}

const hasClosed = (socket: WebSocket) => socket.readyState === socket.CLOSING || socket.readyState === socket.CLOSED;

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return Buffer.concat(data);
  return data instanceof ArrayBuffer ? new Uint8Array(data) : data;
}

function parseClientMessage(data: RawData) {
  try {
    return clientMessageSchema.safeParse(JSON.parse(data.toString())).data ?? null;
  } catch {
    return null;
  }
}
