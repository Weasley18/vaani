import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import { sql } from 'drizzle-orm';
import { ZodError, z } from 'zod';
import type { ApiErrorBody, AppConfig, PerformanceReport, ProviderId } from '@vaani/shared';
import type { Env } from './config/env.ts';
import type { Database } from './db/client.ts';
import { AppError, notFound } from './errors.ts';
import { createPerformanceQueries } from './metrics/performance.ts';
import { createUsage } from './metrics/usage.ts';
import { authenticate, createGuest, rejectCrossOrigin, requireGuest } from './plugins/guest-auth.ts';
import { createAudioStore } from './sessions/audio-store.ts';
import { createRecordingStore } from './sessions/recording-store.ts';
import { createSessionRepository } from './sessions/repository.ts';
import { createRevisionStore } from './sessions/revisions.ts';
import { registerSessionRoutes } from './sessions/routes.ts';
import { DEFAULT_TIMING, type LiveSessionTiming } from './transcription/live-session.ts';
import { LiveSessions } from './transcription/live-sessions.ts';
import type { TranscriptionProvider } from './transcription/providers/types.ts';
import { registerGateway } from './websocket/gateway.ts';

const HOURLY = 60 * 60_000;

interface AppOptions {
  env: Env;
  db: Database;
  providers: Map<ProviderId, TranscriptionProvider>;
  timing?: LiveSessionTiming;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp({ env, db, providers, timing = DEFAULT_TIMING, logger = false }: AppOptions) {
  const app = Fastify({
    logger,
    bodyLimit: 256 * 1024,
    // Fastify ignores a plain hop count, because it is only safe when nothing can bypass the proxy.
    // That holds on the hosting platforms this is meant for, where the container has no public address.
    trustProxy: (_address, hop) => hop < env.TRUSTED_PROXY_HOPS,
  });

  const usage = createUsage(db, env);
  const audioStore = createAudioStore(db);
  const recordingStore = createRecordingStore(db);
  const performance = createPerformanceQueries(db, env.SARVAM_INR_PER_MINUTE);
  const liveSessions = new LiveSessions({
    providers,
    store: recordingStore,
    audioStore,
    usage,
    log: app.log,
    timing,
    maxSessions: env.MAX_CONCURRENT_SESSIONS,
    maxRecordingMs: env.MAX_RECORDING_MINUTES,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        imgSrc: ["'self'", 'data:'],
        mediaSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
  });
  app.addHook('onSend', async (_request, reply) => {
    reply.header('permissions-policy', 'microphone=(self), camera=(), geolocation=()');
  });
  await app.register(cookie);
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });
  await app.register(websocket, {
    options: { maxPayload: 8 * 1024 },
    // The default closes every socket first, which would cut recordings off instead of finishing them.
    async preClose() {
      await liveSessions.shutdown();
      for (const client of app.websocketServer.clients) client.close(1012);
      app.websocketServer.close();
    },
  });

  app.setErrorHandler((error: FastifyError | AppError | ZodError, request, reply) => {
    const { statusCode, body } = toErrorResponse(error);
    if (statusCode >= 500) request.log.error({ err: error }, 'request failed');
    return reply.code(statusCode).send(body);
  });

  app.get('/health', { config: { rateLimit: false }, logLevel: 'warn' }, async () => ({ status: 'ok' }));
  app.get('/ready', { config: { rateLimit: false }, logLevel: 'warn' }, async (request, reply) => {
    try {
      await db.execute(sql`select 1`);
      return { status: 'ready' };
    } catch (error) {
      request.log.error({ err: error }, 'database is not reachable');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  const guestLimit = app.createRateLimit({ max: env.GUESTS_PER_HOUR_PER_IP, timeWindow: HOURLY });
  const appConfig = async (userId: string): Promise<AppConfig> => ({
    engines: Array.from(providers.values(), (provider) => provider.info).sort(
      (a, b) => Number(b.id === env.DEFAULT_PROVIDER) - Number(a.id === env.DEFAULT_PROVIDER),
    ),
    maxRecordingMs: env.MAX_RECORDING_MINUTES,
    audioRetentionDays: env.AUDIO_RETENTION_DAYS,
    remainingMs: await usage.remainingForUser(userId),
  });

  await app.register(async (secured) => {
    secured.addHook('onRequest', rejectCrossOrigin);

    secured.post('/api/guest', async (request, reply) => {
      const existing = await authenticate(db, request);
      if (existing) return appConfig(existing);
      const limit = await guestLimit(request);
      if (!limit.isAllowed && limit.isExceeded) {
        throw new AppError(429, 'too_many_guests', 'Too many new visitors from this network. Try again in an hour.');
      }
      return appConfig(await createGuest(db, reply));
    });

    registerGateway(secured, { db, liveSessions });

    await secured.register(async (members) => {
      members.addHook('preHandler', requireGuest(db));
      members.get('/api/config', async (request) => appConfig(request.userId));
      members.get('/api/performance', async (request): Promise<PerformanceReport> => {
        const [report, budget] = await Promise.all([performance.forUser(request.userId), usage.dailyBudget()]);
        return {
          ...report,
          server: {
            activeSessions: liveSessions.count,
            maxSessions: env.MAX_CONCURRENT_SESSIONS,
            dailyBudgetUsedMs: budget.usedMs,
            dailyBudgetMs: budget.limitMs,
          },
        };
      });
      registerSessionRoutes(members, {
        repository: createSessionRepository(db),
        revisions: createRevisionStore(db),
        audioStore,
        performance,
        liveSessions,
        providers,
        defaultProvider: env.DEFAULT_PROVIDER,
      });
    });
  });

  if (env.WEB_DIST) {
    await app.register(fastifyStatic, {
      root: env.WEB_DIST,
      wildcard: false,
      cacheControl: false,
      setHeaders: (reply, path) => {
        // Vite puts a content hash in the name of everything under assets/.
        const immutable = path.includes('/assets/');
        reply.header('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }
  app.setNotFoundHandler((request, reply) => {
    const isPage = request.method === 'GET' && !/^\/(api|ws|assets)\//.test(request.url);
    if (env.WEB_DIST && isPage) return reply.sendFile('index.html');
    const { statusCode, body } = toErrorResponse(notFound('Page'));
    return reply.code(statusCode).send(body);
  });

  const deleteExpiredAudio = async () => {
    const blocks = await audioStore.deleteExpired(env.AUDIO_RETENTION_DAYS);
    if (blocks > 0) app.log.info({ blocks }, 'deleted expired recording audio');
  };
  const cleanup = setInterval(() => {
    deleteExpiredAudio().catch((error) => app.log.error({ err: error }, 'audio cleanup failed'));
  }, HOURLY);

  app.addHook('onReady', async () => {
    const interrupted = await recordingStore.recoverAfterRestart();
    if (interrupted > 0) app.log.warn({ interrupted }, 'found recordings cut off by a restart');
    await deleteExpiredAudio();
  });
  app.addHook('onClose', async () => clearInterval(cleanup));

  return app;
}

function toErrorResponse(error: FastifyError | AppError | ZodError): { statusCode: number; body: ApiErrorBody } {
  if (error instanceof ZodError) {
    const details = z.flattenError(error);
    return { statusCode: 400, body: { error: { code: 'invalid_request', message: 'The request is not valid.', details } } };
  }
  if (error instanceof AppError) {
    const { code, message, details } = error;
    return { statusCode: error.statusCode, body: { error: { code, message, ...(details ? { details } : {}) } } };
  }
  const statusCode = error.statusCode ?? 500;
  if (statusCode === 429) {
    return { statusCode, body: { error: { code: 'rate_limited', message: 'Too many requests. Slow down a little.' } } };
  }
  if (statusCode < 500) return { statusCode, body: { error: { code: 'invalid_request', message: error.message } } };
  return { statusCode: 500, body: { error: { code: 'internal', message: 'Something went wrong on the server.' } } };
}
