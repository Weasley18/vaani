import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { ProviderId } from '@vaani/shared';
import {
  createSessionSchema,
  exportSchema,
  listSessionsSchema,
  updateSegmentSchema,
  updateSessionSchema,
} from '@vaani/shared/schemas';
import { AppError, notFound } from '../errors.ts';
import type { PerformanceQueries } from '../metrics/performance.ts';
import type { LiveSessions } from '../transcription/live-sessions.ts';
import type { TranscriptionProvider } from '../transcription/providers/types.ts';
import type { AudioStore } from './audio-store.ts';
import { exportTranscript } from './export.ts';
import type { SessionRepository } from './repository.ts';
import type { RevisionStore } from './revisions.ts';

interface Deps {
  repository: SessionRepository;
  revisions: RevisionStore;
  audioStore: AudioStore;
  performance: PerformanceQueries;
  liveSessions: LiveSessions;
  providers: Map<ProviderId, TranscriptionProvider>;
  defaultProvider: ProviderId;
}

const sessionParams = z.object({ id: z.uuid() });
const segmentParams = sessionParams.extend({ segmentId: z.uuid() });
const revisionParams = sessionParams.extend({ revisionId: z.uuid() });

/** Enough for a few seconds of playback per request, so seeking never loads a whole recording. */
const MAX_AUDIO_RANGE_BYTES = 1_000_000;

export function registerSessionRoutes(app: FastifyInstance, deps: Deps) {
  const { repository, revisions, audioStore, performance, liveSessions, providers } = deps;

  app.post('/api/sessions', async (request, reply) => {
    const input = createSessionSchema.parse(request.body ?? {});
    const provider = providers.get(input.provider ?? deps.defaultProvider);
    if (!provider) throw new AppError(503, 'provider_unavailable', 'This speech engine is not set up on the server.');
    const { id, label, model, modes } = provider.info;
    if (!modes.includes(input.mode)) {
      throw new AppError(400, 'mode_unsupported', `${label} does not support this transcription mode.`);
    }
    reply.code(201);
    return repository.create({ ...input, userId: request.userId, provider: id, model });
  });

  app.get('/api/sessions', async (request) =>
    repository.list(request.userId, listSessionsSchema.parse(request.query)),
  );

  app.get('/api/sessions/:id', async (request) => {
    const { id } = sessionParams.parse(request.params);
    return repository.get(id, request.userId);
  });

  app.patch('/api/sessions/:id', async (request) => {
    const { id } = sessionParams.parse(request.params);
    const { title } = updateSessionSchema.parse(request.body);
    return repository.rename(id, request.userId, title);
  });

  app.delete('/api/sessions/:id', async (request, reply) => {
    const { id } = sessionParams.parse(request.params);
    if (liveSessions.has(id)) {
      await repository.assertOwned(id, request.userId);
      throw new AppError(409, 'recording_in_progress', 'Stop the recording before deleting it.');
    }
    await repository.remove(id, request.userId);
    return reply.code(204).send();
  });

  app.get('/api/sessions/:id/segments', async (request) => {
    const { id } = sessionParams.parse(request.params);
    return (await repository.get(id, request.userId)).segments;
  });

  app.patch('/api/sessions/:id/segments/:segmentId', async (request) => {
    const { id, segmentId } = segmentParams.parse(request.params);
    const { text } = updateSegmentSchema.parse(request.body);
    return revisions.editSegment(id, segmentId, request.userId, text);
  });

  app.get('/api/sessions/:id/revisions', async (request) => {
    const { id } = sessionParams.parse(request.params);
    await repository.assertOwned(id, request.userId);
    return revisions.list(id);
  });

  app.get('/api/sessions/:id/revisions/:revisionId', async (request) => {
    const { id, revisionId } = revisionParams.parse(request.params);
    await repository.assertOwned(id, request.userId);
    return revisions.content(id, revisionId);
  });

  app.post('/api/sessions/:id/revisions/:revisionId/restore', async (request) => {
    const { id, revisionId } = revisionParams.parse(request.params);
    await revisions.restore(id, revisionId, request.userId);
    return repository.get(id, request.userId);
  });

  app.get('/api/sessions/:id/export', async (request, reply) => {
    const { id } = sessionParams.parse(request.params);
    const { format, version } = exportSchema.parse(request.query);
    const file = exportTranscript(await repository.get(id, request.userId), format, version);
    return reply.type(file.contentType).header('content-disposition', file.disposition).send(file.body);
  });

  app.get('/api/sessions/:id/metrics', async (request) => {
    const { id } = sessionParams.parse(request.params);
    await repository.assertOwned(id, request.userId);
    const metrics = await performance.forSession(id);
    if (!metrics) throw notFound('Metrics for this recording');
    return metrics;
  });

  app.get('/api/sessions/:id/audio', async (request, reply) => {
    const { id } = sessionParams.parse(request.params);
    await repository.assertOwned(id, request.userId);
    const size = await audioStore.wavSize(id);
    if (size === null) throw notFound('Audio for this recording');
    return sendAudio(request, reply, size, (start, end) => audioStore.readWav(id, start, end, size));
  });
}

async function sendAudio(
  request: FastifyRequest,
  reply: FastifyReply,
  size: number,
  read: (start: number, end: number) => Promise<Buffer>,
) {
  reply.type('audio/wav').headers({ 'accept-ranges': 'bytes', 'cache-control': 'private, no-store' });
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
  if (!range) return reply.send(await read(0, size - 1));

  const start = Number(range[1]);
  const requestedEnd = range[2] ? Number(range[2]) : size - 1;
  if (start >= size || requestedEnd < start) {
    return reply.code(416).header('content-range', `bytes */${size}`).send();
  }
  const end = Math.min(requestedEnd, size - 1, start + MAX_AUDIO_RANGE_BYTES - 1);
  return reply
    .code(206)
    .header('content-range', `bytes ${start}-${end}/${size}`)
    .send(await read(start, end));
}
