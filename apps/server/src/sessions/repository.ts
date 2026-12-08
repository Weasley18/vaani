import { and, asc, count, desc, eq, exists, ilike, ne, or, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import {
  orderSegments,
  type CreateSessionInput,
  type SessionDetail,
  type SessionPage,
  type SessionSummary,
  type SortOption,
} from '@vaani/shared';
import type { createSessionSchema, listSessionsSchema } from '@vaani/shared/schemas';
import type { Database } from '../db/client.ts';
import { segments, sessionAudio, sessions } from '../db/schema.ts';
import { notFound } from '../errors.ts';
import { toSegment, toSessionSummary } from './mappers.ts';

const PREVIEW_SEGMENTS = 6;

/** Must match the expression in segments_text_trgm_idx for the index to be used. */
const currentText = sql<string>`coalesce(${segments.editedText}, ${segments.originalText})`;

const ORDER: Record<SortOption, SQL[]> = {
  newest: [desc(sessions.createdAt), desc(sessions.id)],
  oldest: [asc(sessions.createdAt), asc(sessions.id)],
  longest: [desc(sessions.durationMs), desc(sessions.id)],
  title: [asc(sql`lower(${sessions.title})`), asc(sessions.id)],
};

type NewSession = Omit<z.output<typeof createSessionSchema>, 'provider'> & {
  userId: string;
  provider: NonNullable<CreateSessionInput['provider']>;
  model: string;
};

export type SessionRepository = ReturnType<typeof createSessionRepository>;

export function createSessionRepository(db: Database) {
  const owned = (id: string, userId: string) => and(eq(sessions.id, id), eq(sessions.userId, userId));

  const hasAudio = sql<boolean>`exists (${db
    .select({ one: sql`1` })
    .from(sessionAudio)
    .where(eq(sessionAudio.sessionId, sessions.id))})`;

  return {
    async create({ title = 'Untitled recording', ...session }: NewSession): Promise<SessionSummary> {
      const [row] = await db
        .insert(sessions)
        .values({ ...session, title: title.normalize('NFC') })
        .returning();
      return toSessionSummary(row!);
    },

    async list(userId: string, query: z.output<typeof listSessionsSchema>): Promise<SessionPage> {
      // Indian scripts can encode the same letter in more than one way, so both sides are normalised.
      const pattern = query.q ? `%${escapeLike(query.q.normalize('NFC'))}%` : null;
      const matchingSegment = (match: string) => and(eq(segments.sessionId, sessions.id), ilike(currentText, match));

      const where = and(
        eq(sessions.userId, userId),
        ne(sessions.status, 'created'),
        query.status && eq(sessions.status, query.status),
        query.mode && eq(sessions.mode, query.mode),
        pattern
          ? or(
              ilike(sessions.title, pattern),
              exists(db.select({ one: sql`1` }).from(segments).where(matchingSegment(pattern))),
            )
          : undefined,
      );

      const opening = db
        .select({ text: currentText.as('text'), seq: segments.seq })
        .from(segments)
        .where(and(eq(segments.sessionId, sessions.id), eq(segments.kind, 'speech')))
        .orderBy(asc(segments.seq))
        .limit(PREVIEW_SEGMENTS)
        .as('opening');
      const openingText = sql`(${db
        .select({ text: sql`string_agg(${opening.text}, ' ' order by ${opening.seq})` })
        .from(opening)})`;
      // A search result should show why it matched.
      const matchText = pattern
        ? sql`(${db
            .select({ text: currentText })
            .from(segments)
            .where(matchingSegment(pattern))
            .orderBy(asc(segments.seq))
            .limit(1)})`
        : sql`null`;

      const [rows, totals] = await Promise.all([
        db
          .select({
            session: sessions,
            hasAudio,
            preview: sql<string>`left(coalesce(${matchText}, ${openingText}, ''), 280)`,
          })
          .from(sessions)
          .where(where)
          .orderBy(...ORDER[query.sort])
          .limit(query.pageSize)
          .offset((query.page - 1) * query.pageSize),
        db.select({ total: count() }).from(sessions).where(where),
      ]);
      return {
        items: rows.map((row) => ({ ...toSessionSummary(row.session, row.hasAudio), preview: row.preview })),
        total: totals[0]?.total ?? 0,
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    async get(id: string, userId: string): Promise<SessionDetail> {
      const [row] = await db.select({ session: sessions, hasAudio }).from(sessions).where(owned(id, userId));
      if (!row) throw notFound('Recording');
      const rows = await db.query.segments.findMany({ where: eq(segments.sessionId, id) });
      return { ...toSessionSummary(row.session, row.hasAudio), segments: orderSegments(rows.map(toSegment)) };
    },

    async assertOwned(id: string, userId: string) {
      const [row] = await db.select({ id: sessions.id }).from(sessions).where(owned(id, userId));
      if (!row) throw notFound('Recording');
    },

    async rename(id: string, userId: string, title: string): Promise<SessionSummary> {
      const [row] = await db
        .update(sessions)
        .set({ title: title.normalize('NFC'), updatedAt: new Date() })
        .where(owned(id, userId))
        .returning({ session: sessions, hasAudio });
      if (!row) throw notFound('Recording');
      return toSessionSummary(row.session, row.hasAudio);
    },

    async remove(id: string, userId: string) {
      const deleted = await db.delete(sessions).where(owned(id, userId)).returning({ id: sessions.id });
      if (deleted.length === 0) throw notFound('Recording');
    },
  };
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');
