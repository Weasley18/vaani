import { t, type MessageKey } from '@/i18n';
import type { MicrophoneProblem } from '@/recording/microphone';
import type { RecorderError } from '@/recording/recorder';

type ProblemKey = Extract<MessageKey, `problem.${string}.advice`> extends `${infer Key}.advice` ? Key : never;

const MICROPHONE: Record<MicrophoneProblem, ProblemKey> = {
  denied: 'problem.micDenied',
  missing: 'problem.micMissing',
  busy: 'problem.micBusy',
  insecure: 'problem.micInsecure',
  failed: 'problem.micFailed',
};

const SERVER: Record<string, ProblemKey> = {
  provider_quota: 'problem.quota',
  provider_auth: 'problem.auth',
  provider_unavailable: 'problem.engine',
  usage_limit: 'problem.usage',
  server_busy: 'problem.busy',
  connection_lost: 'problem.lost',
  offline: 'problem.lost',
  already_recording: 'problem.elsewhere',
  replaced: 'problem.elsewhere',
};

export function describeProblem(error: RecorderError) {
  const key = error.source === 'microphone' ? MICROPHONE[error.problem] : (SERVER[error.code] ?? 'problem.stopped');
  return { title: t(key), advice: t(`${key}.advice`) };
}
