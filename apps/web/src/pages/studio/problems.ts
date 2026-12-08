import type { MicrophoneProblem } from '@/recording/microphone';
import type { RecorderError } from '@/recording/recorder';

interface Problem {
  title: string;
  advice: string;
}

const MICROPHONE: Record<MicrophoneProblem, Problem> = {
  denied: {
    title: 'Microphone access is blocked',
    advice: 'Allow the microphone for this site from the icon next to the address bar, then try again.',
  },
  missing: { title: 'No microphone found', advice: 'Connect a microphone or headset, then try again.' },
  busy: { title: 'The microphone is in use', advice: 'Close the other app or tab that is using it, then try again.' },
  insecure: { title: 'Recording needs a secure page', advice: 'Open this site with https:// in the address.' },
  failed: { title: 'The microphone could not be started', advice: 'Reload the page and try again.' },
};

const SERVER: Record<string, Problem> = {
  provider_quota: {
    title: 'The speech engine is out of credit',
    advice: 'Recording will work again once the owner of this site tops it up.',
  },
  provider_auth: {
    title: 'The speech engine rejected this server',
    advice: 'Its API key needs to be checked by the owner of this site.',
  },
  provider_unavailable: {
    title: 'The speech engine is not responding',
    advice: 'This usually passes within a few minutes.',
  },
  usage_limit: {
    title: 'Today’s recording time is used up',
    advice: 'This is a demo with a daily limit. It frees up over the next 24 hours.',
  },
  server_busy: { title: 'All recording slots are in use', advice: 'Try again in a few minutes.' },
  connection_lost: { title: 'The connection did not come back', advice: 'Check your network before recording again.' },
};

export function describeProblem(error: RecorderError): Problem {
  if (error.source === 'microphone') return MICROPHONE[error.problem];
  return SERVER[error.code] ?? { title: 'The recording stopped', advice: error.message };
}
