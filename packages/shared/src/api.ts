import { z } from 'zod';
import { LANGUAGE_CODES, TRANSCRIPTION_MODES, type LanguageCode, type TranscriptionMode } from './modes.ts';

export const PROVIDER_IDS = ['sarvam', 'whisper'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export const STORED_STATUSES = ['created', 'recording', 'completed', 'interrupted', 'failed'] as const;
export type StoredStatus = (typeof STORED_STATUSES)[number];

const title = z.string().trim().min(1).max(200);

export const createSessionSchema = z.object({
  title: title.optional(),
  mode: z.enum(TRANSCRIPTION_MODES).default('codemix'),
  language: z.enum(LANGUAGE_CODES).default('auto'),
  provider: z.enum(PROVIDER_IDS).optional(),
  keepAudio: z.boolean().default(false),
});
export type CreateSessionInput = z.input<typeof createSessionSchema>;

export const updateSessionSchema = z.object({ title });

export const updateSegmentSchema = z.object({ text: z.string().max(10_000) });

export const SORT_OPTIONS = ['newest', 'oldest', 'longest', 'title'] as const;
export type SortOption = (typeof SORT_OPTIONS)[number];

export const listSessionsSchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(STORED_STATUSES).optional(),
  mode: z.enum(TRANSCRIPTION_MODES).optional(),
  sort: z.enum(SORT_OPTIONS).default('newest'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListSessionsQuery = z.input<typeof listSessionsSchema>;

export const EXPORT_FORMATS = ['txt', 'json', 'srt'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const exportSchema = z.object({
  format: z.enum(EXPORT_FORMATS).default('txt'),
  version: z.enum(['edited', 'original']).default('edited'),
});

export interface SessionSummary {
  id: string;
  title: string;
  status: StoredStatus;
  provider: ProviderId;
  model: string;
  mode: TranscriptionMode;
  language: LanguageCode;
  durationMs: number;
  hasAudio: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SessionListItem extends SessionSummary {
  preview: string;
}

export interface SessionPage {
  items: SessionListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Segment {
  id: string;
  seq: number;
  /** A gap marks audio that was recorded but could not be transcribed. */
  kind: 'speech' | 'gap';
  mode: TranscriptionMode;
  originalText: string;
  editedText: string | null;
  /** Source-language live draft, kept when the mode rewrites the final text (e.g. translation). */
  sourceText: string | null;
  startMs: number | null;
  endMs: number | null;
  language: string | null;
}

export const segmentText = (segment: Pick<Segment, 'originalText' | 'editedText'>) =>
  segment.editedText ?? segment.originalText;

/**
 * Speech is ordered by sequence number. A gap is noticed as soon as audio goes missing, often before the
 * speech ahead of it has been transcribed, so it is placed by time instead.
 */
export function orderSegments<T extends Pick<Segment, 'seq' | 'kind' | 'startMs'>>(segments: readonly T[]): T[] {
  const ordered = segments.filter((segment) => segment.kind === 'speech').sort((a, b) => a.seq - b.seq);
  const gaps = segments.filter((segment) => segment.kind === 'gap').sort((a, b) => a.startMs! - b.startMs!);
  for (const gap of gaps) {
    const next = ordered.findIndex((segment) => segment.startMs !== null && segment.startMs >= gap.startMs!);
    ordered.splice(next === -1 ? ordered.length : next, 0, gap);
  }
  return ordered;
}

export interface SessionDetail extends SessionSummary {
  segments: Segment[];
}

export interface Revision {
  id: string;
  version: number;
  kind: 'original' | 'edit' | 'restore';
  createdAt: string;
  updatedAt: string;
  preview: string;
}

export interface SessionMetrics {
  firstPartialMs: number | null;
  finalizationP50Ms: number | null;
  finalizationP95Ms: number | null;
  audioMs: number;
  billedAudioMs: number;
  processingMs: number;
  lostAudioMs: number;
  maxQueueMs: number;
  clientReconnects: number;
  providerReconnects: number;
  errorCount: number;
}

export interface EngineInfo {
  id: ProviderId;
  label: string;
  model: string;
  modes: TranscriptionMode[];
  selfHosted: boolean;
}

export interface AppConfig {
  engines: EngineInfo[];
  maxRecordingMs: number;
  audioRetentionDays: number;
  /** What this visitor can still record today, after personal and site-wide limits. */
  remainingMs: number;
}

export interface PerformanceReport {
  totals: {
    sessions: number;
    audioMs: number;
    billedAudioMs: number;
    lostAudioMs: number;
    clientReconnects: number;
    providerReconnects: number;
    errors: number;
    estimatedCostInr: number;
  };
  latency: Array<{
    provider: ProviderId;
    model: string;
    utterances: number;
    firstPartialP50Ms: number | null;
    firstPartialP95Ms: number | null;
    finalizationP50Ms: number | null;
    finalizationP95Ms: number | null;
  }>;
  recent: Array<{ id: string; title: string; createdAt: string; provider: ProviderId; metrics: SessionMetrics }>;
  server: { activeSessions: number; maxSessions: number; dailyBudgetUsedMs: number; dailyBudgetMs: number };
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
