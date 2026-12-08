import type { Segment, SessionSummary } from '@vaani/shared';
import type { segments, sessions } from '../db/schema.ts';

export type SessionRow = typeof sessions.$inferSelect;
export type SegmentRow = typeof segments.$inferSelect;

export function toSessionSummary(row: SessionRow, hasAudio = false): SessionSummary {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    provider: row.provider,
    model: row.model,
    mode: row.mode,
    language: row.language,
    durationMs: row.durationMs,
    hasAudio,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toSegment(row: SegmentRow): Segment {
  return {
    id: row.id,
    seq: row.seq,
    kind: row.kind,
    mode: row.mode,
    originalText: row.originalText,
    editedText: row.editedText,
    sourceText: row.sourceText,
    startMs: row.startMs,
    endMs: row.endMs,
    language: row.language,
  };
}
