import type { ProviderId } from '@vaani/shared';
import type { Env } from '../../config/env.ts';
import { createSarvamProvider } from './sarvam.ts';
import type { TranscriptionProvider } from './types.ts';

/** Only engines that are configured are offered to users. */
export function createProviders(env: Env) {
  const providers = new Map<ProviderId, TranscriptionProvider>();
  if (env.SARVAM_API_KEY) {
    const config = { apiKey: env.SARVAM_API_KEY, url: env.SARVAM_WS_URL, model: env.SARVAM_MODEL };
    providers.set('sarvam', createSarvamProvider(config));
  }
  return providers;
}
