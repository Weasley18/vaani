import { z } from 'zod';
import { ProviderError } from './types.ts';

// Sarvam's AsyncAPI document types its float fields as strings while the guide shows numbers.
const float = z.union([z.number(), z.string()]).transform(Number).pipe(z.number());

const utterance = { utterance_idx: z.number().int() };

const sarvamMessageSchema = z.discriminatedUnion('event', [
  z.object({ event: z.literal('session.begin'), request_id: z.string() }),
  z.object({ event: z.literal('vad.speech_start'), ...utterance }),
  z.object({ event: z.literal('vad.speech_end'), ...utterance }),
  z.object({
    event: z.literal('transcript.partial'),
    ...utterance,
    text: z.string(),
    language: z.string().nullish(),
  }),
  z.object({
    event: z.literal('transcript.final'),
    ...utterance,
    text: z.string(),
    language: z.string().nullish(),
    start_s: float.nullish(),
    end_s: float.nullish(),
  }),
  z.object({ event: z.literal('config.updated'), applied: z.array(z.string()) }),
  z.object({ event: z.literal('pong') }),
  z.object({ event: z.literal('session.end'), audio_duration_s: float.nullish() }),
  z.object({
    event: z.literal('error'),
    code: z.string(),
    message: z.string(),
    is_fatal: z.boolean(),
    status_code: z.number().nullish(),
  }),
]);

export type SarvamMessage = z.infer<typeof sarvamMessageSchema>;
export type SarvamErrorMessage = Extract<SarvamMessage, { event: 'error' }>;

/** Returns null for anything undocumented, so a new event type cannot break a recording. */
export function parseSarvamMessage(raw: string): SarvamMessage | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = sarvamMessageSchema.safeParse(json);
  return result.success ? result.data : null;
}

export function errorFromMessage({ code, message, status_code: status }: SarvamErrorMessage): ProviderError {
  if (status === 402 || code.includes('quota') || code.includes('budget')) return new ProviderError('quota', message);
  if (status === 401 || status === 403 || code.includes('key')) return new ProviderError('auth', message);
  if (status === 429 || code.includes('rate_limit')) return new ProviderError('rate_limited', message);
  if (code.startsWith('invalid_')) return new ProviderError('rejected', message);
  return new ProviderError('unavailable', message);
}

/**
 * Only used when the socket closed without an `error` event. Sarvam closes with 1003 for a bad key,
 * an empty balance and rate limiting alike, so without the event the cause is unknown and retrying
 * could burn through the request allowance.
 */
export function errorFromClose(code: number, reason: string): ProviderError {
  const message = reason || `Connection closed (${code})`;
  if (code === 1003 || code === 4000) return new ProviderError('rejected', message);
  return new ProviderError('unavailable', message);
}
