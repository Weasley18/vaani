import { and, desc, eq, ne, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { PerformanceReport, SessionMetrics } from '@vaani/shared';
import type { Database } from '../db/client.ts';
import { segments, sessionMetrics, sessions } from '../db/schema.ts';

const RECENT_SESSIONS = 12;

const percentile = (fraction: number, column: AnyPgColumn) =>
  sql<number | null>`round(percentile_cont(${sql.raw(String(fraction))}) within group (order by ${column}))::int`;
const total = (value: AnyPgColumn | SQL) => sql<number>`coalesce(sum(${value}), 0)::float8`;

export type PerformanceQueries = ReturnType<typeof createPerformanceQueries>;

export function createPerformanceQueries(db: Database, inrPerMinute: number) {
  const perSession = db
    .select({
      sessionId: segments.sessionId,
      firstPartialMs: sql<number | null>`(array_agg(${segments.firstPartialMs} order by ${segments.seq})
        filter (where ${segments.firstPartialMs} is not null))[1]`.as('first_partial'),
      finalizationP50Ms: percentile(0.5, segments.finalizationMs).as('finalization_p50'),
      finalizationP95Ms: percentile(0.95, segments.finalizationMs).as('finalization_p95'),
    })
    .from(segments)
    .groupBy(segments.sessionId)
    .as('per_session');

  const selectMetrics = () =>
    db
      .select({
        id: sessions.id,
        title: sessions.title,
        createdAt: sessions.createdAt,
        provider: sessions.provider,
        audioMs: sessions.durationMs,
        counters: sessionMetrics,
        firstPartialMs: perSession.firstPartialMs,
        finalizationP50Ms: perSession.finalizationP50Ms,
        finalizationP95Ms: perSession.finalizationP95Ms,
      })
      .from(sessions)
      .innerJoin(sessionMetrics, eq(sessionMetrics.sessionId, sessions.id))
      .leftJoin(perSession, eq(perSession.sessionId, sessions.id));

  type MetricsRow = Awaited<ReturnType<typeof selectMetrics>>[number];

  return {
    async forSession(sessionId: string): Promise<SessionMetrics | null> {
      const [row] = await selectMetrics().where(eq(sessions.id, sessionId));
      return row ? toMetrics(row) : null;
    },

    async forUser(userId: string): Promise<Omit<PerformanceReport, 'server'>> {
      const [[totals], latency, recent] = await Promise.all([
        db
          .select({
            sessions: sql<number>`count(*)::int`,
            audioMs: total(sessions.durationMs),
            billedAudioMs: total(sessionMetrics.billedAudioMs),
            lostAudioMs: total(sessionMetrics.lostAudioMs),
            clientReconnects: total(sessionMetrics.clientReconnects),
            providerReconnects: total(sessionMetrics.providerReconnects),
            errors: total(sessionMetrics.errorCount),
            estimatedCostInr: total(
              sql`case when ${sessions.provider} = 'sarvam' then ${sessionMetrics.billedAudioMs} / 60000.0 * ${inrPerMinute}::float8 else 0 end`,
            ),
          })
          .from(sessions)
          .innerJoin(sessionMetrics, eq(sessionMetrics.sessionId, sessions.id))
          .where(eq(sessions.userId, userId)),
        db
          .select({
            provider: sessions.provider,
            model: sessions.model,
            utterances: sql<number>`count(*)::int`,
            firstPartialP50Ms: percentile(0.5, segments.firstPartialMs),
            firstPartialP95Ms: percentile(0.95, segments.firstPartialMs),
            finalizationP50Ms: percentile(0.5, segments.finalizationMs),
            finalizationP95Ms: percentile(0.95, segments.finalizationMs),
          })
          .from(segments)
          .innerJoin(sessions, eq(sessions.id, segments.sessionId))
          .where(and(eq(sessions.userId, userId), eq(segments.kind, 'speech')))
          .groupBy(sessions.provider, sessions.model),
        selectMetrics()
          .where(and(eq(sessions.userId, userId), ne(sessions.status, 'created')))
          .orderBy(desc(sessions.createdAt))
          .limit(RECENT_SESSIONS),
      ]);
      return {
        totals: totals!,
        latency,
        recent: recent.map((row) => ({
          id: row.id,
          title: row.title,
          createdAt: row.createdAt.toISOString(),
          provider: row.provider,
          metrics: toMetrics(row),
        })),
      };
    },
  };

  function toMetrics({ counters, ...row }: MetricsRow): SessionMetrics {
    return {
      firstPartialMs: row.firstPartialMs,
      finalizationP50Ms: row.finalizationP50Ms,
      finalizationP95Ms: row.finalizationP95Ms,
      audioMs: row.audioMs,
      billedAudioMs: counters.billedAudioMs,
      processingMs: counters.processingMs,
      lostAudioMs: counters.lostAudioMs,
      maxQueueMs: counters.maxQueueMs,
      clientReconnects: counters.clientReconnects,
      providerReconnects: counters.providerReconnects,
      errorCount: counters.errorCount,
    };
  }
}
