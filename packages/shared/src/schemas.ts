/**
 * Validation for everything the browser sends. Only the server runs these; the browser uses the types,
 * which is why they have their own entry point and stay out of its bundle.
 */
import { z } from 'zod';
import { EXPORT_FORMATS, PROVIDER_IDS, SORT_OPTIONS, STORED_STATUSES } from './api.ts';
import { LANGUAGE_CODES, TRANSCRIPTION_MODES } from './modes.ts';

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

export const listSessionsSchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(STORED_STATUSES).optional(),
  mode: z.enum(TRANSCRIPTION_MODES).optional(),
  sort: z.enum(SORT_OPTIONS).default('newest'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListSessionsQuery = Partial<z.output<typeof listSessionsSchema>>;

export const exportSchema = z.object({
  format: z.enum(EXPORT_FORMATS).default('txt'),
  version: z.enum(['edited', 'original']).default('edited'),
});

/** Control messages during a recording. Audio is sent separately, as binary frames (see audio.ts). */
export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('session.pause') }),
  z.object({ type: z.literal('session.resume') }),
  z.object({ type: z.literal('session.stop') }),
  z.object({ type: z.literal('mode.set'), mode: z.enum(TRANSCRIPTION_MODES) }),
  z.object({ type: z.literal('ping'), sentAt: z.number() }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;
