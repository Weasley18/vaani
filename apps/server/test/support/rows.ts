import { eq } from 'drizzle-orm';
import type { Database } from '../../src/db/client.ts';
import { segments, sessionAudio as audioTable } from '../../src/db/schema.ts';

export const transcriptRowsFor = (db: Database, sessionId: string) =>
  db.$count(segments, eq(segments.sessionId, sessionId));

export const sessionAudio = (db: Database, sessionId: string) =>
  db.$count(audioTable, eq(audioTable.sessionId, sessionId));
