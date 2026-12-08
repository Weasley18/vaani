import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { Revision, Segment } from '@vaani/shared';
import type { Database, Transaction } from '../db/client.ts';
import { revisions, segments, sessions, type RevisionContent } from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { toSegment } from './mappers.ts';

/** Autosave fires every second or so while typing; edits this close together are one revision. */
const EDIT_BURST_MS = 2 * 60_000;

export type RevisionStore = ReturnType<typeof createRevisionStore>;

/**
 * Every revision is a full copy of the transcript text, so restoring one never depends on the others.
 * Version 0 is the engine's own output. It is written together with the first edit, which makes
 * "restore the original" the same operation as restoring anything else.
 */
export function createRevisionStore(db: Database) {
  return {
    async editSegment(sessionId: string, segmentId: string, userId: string, text: string): Promise<Segment> {
      return db.transaction(async (tx) => {
        await lockForEditing(tx, sessionId, userId);
        const normalized = text.trim().normalize('NFC');
        const [row] = await tx
          .update(segments)
          .set({ editedText: sql`nullif(${normalized}::text, ${segments.originalText})` })
          .where(and(eq(segments.id, segmentId), eq(segments.sessionId, sessionId), eq(segments.kind, 'speech')))
          .returning();
        if (!row) throw notFound('Segment');
        await addRevision(tx, sessionId, 'edit');
        return toSegment(row);
      });
    },

    async list(sessionId: string): Promise<Revision[]> {
      const rows = await db.query.revisions.findMany({
        where: eq(revisions.sessionId, sessionId),
        orderBy: asc(revisions.version),
      });
      return rows
        .map((row, i) => ({
          id: row.id,
          version: row.version,
          kind: row.kind,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          preview: firstChange(row.content, rows[i - 1]?.content).slice(0, 140),
        }))
        .reverse();
    },

    async content(sessionId: string, revisionId: string) {
      const row = await db.query.revisions.findFirst({
        where: and(eq(revisions.id, revisionId), eq(revisions.sessionId, sessionId)),
        columns: { content: true },
      });
      if (!row) throw notFound('Revision');
      return row.content;
    },

    async restore(sessionId: string, revisionId: string, userId: string) {
      await db.transaction(async (tx) => {
        await lockForEditing(tx, sessionId, userId);
        const revision = await tx.query.revisions.findFirst({
          where: and(eq(revisions.id, revisionId), eq(revisions.sessionId, sessionId)),
        });
        if (!revision) throw notFound('Revision');
        await tx.execute(sql`
          update ${segments} as s
          set edited_text = nullif(r.text, s.original_text)
          from jsonb_to_recordset(${JSON.stringify(revision.content)}::jsonb) as r("segmentId" uuid, text text)
          where s.id = r."segmentId" and s.session_id = ${sessionId}
        `);
        await addRevision(tx, sessionId, 'restore');
      });
    },
  };
}

/** Holding the session row makes concurrent edits take turns, so version numbers stay consecutive. */
async function lockForEditing(tx: Transaction, sessionId: string, userId: string) {
  const [session] = await tx
    .select({ status: sessions.status })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
    .for('update');
  if (!session) throw notFound('Recording');
  if (session.status === 'recording') {
    throw new AppError(409, 'recording_in_progress', 'Finish the recording before editing its transcript.');
  }
  await tx.update(sessions).set({ updatedAt: new Date() }).where(eq(sessions.id, sessionId));
}

async function addRevision(tx: Transaction, sessionId: string, kind: 'edit' | 'restore') {
  const rows = await tx
    .select({ id: segments.id, original: segments.originalText, edited: segments.editedText })
    .from(segments)
    .where(and(eq(segments.sessionId, sessionId), eq(segments.kind, 'speech')))
    .orderBy(asc(segments.seq));
  const content: RevisionContent = rows.map((row) => ({ segmentId: row.id, text: row.edited ?? row.original }));

  const latest = await tx.query.revisions.findFirst({
    where: eq(revisions.sessionId, sessionId),
    orderBy: desc(revisions.version),
  });
  if (!latest) {
    const original = rows.map((row) => ({ segmentId: row.id, text: row.original }));
    await tx.insert(revisions).values({ sessionId, version: 0, kind: 'original', content: original });
  }
  const now = new Date();
  if (kind === 'edit' && latest?.kind === 'edit' && now.getTime() - latest.updatedAt.getTime() < EDIT_BURST_MS) {
    await tx.update(revisions).set({ content, updatedAt: now }).where(eq(revisions.id, latest.id));
    return;
  }
  await tx.insert(revisions).values({ sessionId, version: (latest?.version ?? 0) + 1, kind, content });
}

function firstChange(content: RevisionContent, previous: RevisionContent | undefined) {
  const before = new Map(previous?.map((segment) => [segment.segmentId, segment.text]));
  const changed = content.find((segment) => before.get(segment.segmentId) !== segment.text);
  return (changed ?? content[0])?.text ?? '';
}
