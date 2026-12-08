import { z } from 'zod';
import { PROVIDER_IDS } from '@vaani/shared';

const minutes = (fallback: number) =>
  z.coerce
    .number()
    .positive()
    .default(fallback)
    .transform((value) => Math.round(value * 60_000));

// An unset variable in a .env file or a compose file arrives as an empty string.
const optionalString = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1),
  /** Number of reverse proxies in front of the server; decides which X-Forwarded-For entry to trust. */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  WEB_DIST: optionalString,

  DEFAULT_PROVIDER: z.enum(PROVIDER_IDS).default('sarvam'),
  SARVAM_API_KEY: optionalString,
  SARVAM_WS_URL: z.string().default('wss://api.sarvam.ai/speech-to-text-realtime/ws'),
  SARVAM_MODEL: z.string().default('saaras:v4'),
  SARVAM_INR_PER_MINUTE: z.coerce.number().min(0).default(0.49),
  WHISPER_WS_URL: optionalString,

  MAX_RECORDING_MINUTES: minutes(10),
  USER_DAILY_MINUTES: minutes(15),
  GLOBAL_DAILY_MINUTES: minutes(30),
  GLOBAL_MONTHLY_MINUTES: minutes(150),
  MAX_CONCURRENT_SESSIONS: z.coerce.number().int().positive().default(5),
  GUESTS_PER_HOUR_PER_IP: z.coerce.number().int().positive().default(10),
  AUDIO_RETENTION_DAYS: z.coerce.number().int().positive().default(7),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
