import { and, asc, eq, lt, sql } from 'drizzle-orm';
import type { StoredStatus, TranscriptionMode } from '@vaani/shared';
import type { Database } from '../db/client.ts';
import { segments, sessionMetrics, sessions } from '../db/schema.ts';
import type { SegmentRow, SessionRow } from './mappers.ts';

export type NewSegment = Omit<SegmentRow, 'sessionId' | 'createdAt' | 'editedText'>;
export type RecordingMetrics = Omit<typeof sessionMetrics.$inferSelect, 'sessionId'>;

/** What a live recording writes while it runs. Reading and editing afterwards is in repository.ts. */
export type RecordingStore = ReturnType<typeof createRecordingStore>;

export function createRecordingStore(db: Database) {
  return {
    async load(sessionId: string, userId: string) {
      const session = await db.query.sessions.findFirst({
        where: and(eq(sessions.id, sessionId), eq(sessions.userId, userId)),
      });
      if (!session) return null;
      const rows = await db.query.segments.findMany({
        where: eq(segments.sessionId, sessionId),
        orderBy: asc(segments.seq),
      });
      return { session, segments: rows };
    },

    /**
     * The segment and the audio position it covers are stored together. If the transaction is retried
     * after a lost acknowledgement, the unique (session_id, seq) key turns the second insert into a no-op.
     */
    async appendSegment(sessionId: string, segment: NewSegment, progress: { committedMs: number; durationMs: number }) {
      await db.transaction(async (tx) => {
        await tx
          .insert(segments)
          .values({ ...segment, sessionId })
          .onConflictDoNothing({ target: [segments.sessionId, segments.seq] });
        await tx
          .update(sessions)
          .set({ ...progress, updatedAt: new Date() })
          .where(eq(sessions.id, sessionId));
      });
    },

    async saveProgress(
      sessionId: string,
      progress: { committedMs: number; durationMs: number; status?: StoredStatus; mode?: TranscriptionMode },
    ): Promise<SessionRow | undefined> {
      const [row] = await db
        .update(sessions)
        .set({ ...progress, updatedAt: new Date() })
        .where(eq(sessions.id, sessionId))
        .returning();
      return row;
    },

    /** Adds to existing values, because a recording that survives a server restart is finished twice. */
    async addMetrics(sessionId: string, metrics: RecordingMetrics) {
      const add = (column: (typeof sessionMetrics)[keyof RecordingMetrics]) =>
        sql`${column} + excluded.${sql.identifier(column.name)}`;
      await db
        .insert(sessionMetrics)
        .values({ ...metrics, sessionId })
        .onConflictDoUpdate({
          target: sessionMetrics.sessionId,
          set: {
            billedAudioMs: add(sessionMetrics.billedAudioMs),
            processingMs: add(sessionMetrics.processingMs),
            lostAudioMs: add(sessionMetrics.lostAudioMs),
            maxQueueMs: sql`greatest(${sessionMetrics.maxQueueMs}, excluded.max_queue_ms)`,
            clientReconnects: add(sessionMetrics.clientReconnects),
            providerReconnects: add(sessionMetrics.providerReconnects),
            errorCount: add(sessionMetrics.errorCount),
            providerRequestIds: sql`${sessionMetrics.providerRequestIds} || excluded.provider_request_ids`,
          },
        });
    },

    /** A recording still marked as running when the server starts was cut off by a crash. */
    async recoverAfterRestart() {
      const interrupted = await db
        .update(sessions)
        .set({ status: 'interrupted' })
        .where(eq(sessions.status, 'recording'))
        .returning({ id: sessions.id });
      await db
        .delete(sessions)
        .where(and(eq(sessions.status, 'created'), lt(sessions.createdAt, sql`now() - interval '1 hour'`)));
      return interrupted.length;
    },

  };
}
