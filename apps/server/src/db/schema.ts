import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { PROVIDER_IDS, STORED_STATUSES, TRANSCRIPTION_MODES, type LanguageCode } from '@vaani/shared';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const sessionStatus = pgEnum('session_status', STORED_STATUSES);
export const transcriptionMode = pgEnum('transcription_mode', TRANSCRIPTION_MODES);
export const providerId = pgEnum('provider_id', PROVIDER_IDS);
export const segmentKind = pgEnum('segment_kind', ['speech', 'gap']);
export const revisionKind = pgEnum('revision_kind', ['original', 'edit', 'restore']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** SHA-256 of the guest cookie. The cookie itself is never stored. */
  authId: text('auth_id').notNull().unique(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
});

export const sessions = pgTable(
  'transcription_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    status: sessionStatus('status').notNull().default('created'),
    provider: providerId('provider').notNull(),
    model: text('model').notNull(),
    mode: transcriptionMode('mode').notNull(),
    language: text('language').$type<LanguageCode>().notNull(),
    durationMs: integer('duration_ms').notNull().default(0),
    /**
     * Everything before this position is either in transcript_segments or known to be silence.
     * It moves in the same transaction as the segment it covers, so replaying audio from here
     * after a crash can neither skip nor repeat speech.
     */
    committedMs: integer('committed_ms').notNull().default(0),
    keepAudio: boolean('keep_audio').notNull().default(false),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('sessions_user_created_idx').on(t.userId, t.createdAt.desc()),
    index('sessions_title_trgm_idx').using('gin', t.title.op('gin_trgm_ops')),
    check('sessions_positions_check', sql`${t.durationMs} >= 0 and ${t.committedMs} >= 0`),
  ],
);

export const segments = pgTable(
  'transcript_segments',
  {
    id: uuid('id').primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    kind: segmentKind('kind').notNull().default('speech'),
    mode: transcriptionMode('mode').notNull(),
    originalText: text('original_text').notNull(),
    editedText: text('edited_text'),
    sourceText: text('source_text'),
    startMs: integer('start_ms'),
    endMs: integer('end_ms'),
    language: text('language'),
    /** Speech detected to first interim text, as observed by this server. */
    firstPartialMs: integer('first_partial_ms'),
    /** End of speech detected to final text, as observed by this server. */
    finalizationMs: integer('finalization_ms'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('segments_session_seq_key').on(t.sessionId, t.seq),
    index('segments_text_trgm_idx').using(
      'gin',
      sql`(coalesce(${t.editedText}, ${t.originalText})) gin_trgm_ops`,
    ),
    check('segments_time_check', sql`${t.endMs} is null or ${t.startMs} is null or ${t.endMs} >= ${t.startMs}`),
  ],
);

export type RevisionContent = Array<{ segmentId: string; text: string }>;

export const revisions = pgTable(
  'transcript_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    kind: revisionKind('kind').notNull(),
    content: jsonb('content').$type<RevisionContent>().notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [unique('revisions_session_version_key').on(t.sessionId, t.version)],
);

export const sessionMetrics = pgTable('session_metrics', {
  sessionId: uuid('session_id')
    .primaryKey()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  billedAudioMs: integer('billed_audio_ms').notNull().default(0),
  processingMs: integer('processing_ms').notNull().default(0),
  lostAudioMs: integer('lost_audio_ms').notNull().default(0),
  maxQueueMs: integer('max_queue_ms').notNull().default(0),
  clientReconnects: integer('client_reconnects').notNull().default(0),
  providerReconnects: integer('provider_reconnects').notNull().default(0),
  errorCount: integer('error_count').notNull().default(0),
  /** Provider-side request ids, for support tickets. */
  providerRequestIds: text('provider_request_ids').array().notNull().default(sql`'{}'::text[]`),
});

/** Opt-in recording audio: ten-second blocks of 16 kHz PCM16, so it can be streamed and seeked. */
export const sessionAudio = pgTable(
  'session_audio',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    block: integer('block').notNull(),
    pcm: bytea('pcm').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.block] }), index('session_audio_created_idx').on(t.createdAt)],
);

/**
 * Audio sent to a provider, for enforcing spend limits. Deliberately not tied to the session by a
 * foreign key: deleting a transcript must not refund the quota it used.
 */
export const usageLedger = pgTable(
  'usage_ledger',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    provider: providerId('provider').notNull(),
    audioMs: integer('audio_ms').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('usage_created_idx').on(t.createdAt),
    index('usage_user_created_idx').on(t.userId, t.createdAt),
    check('usage_audio_check', sql`${t.audioMs} > 0`),
  ],
);
