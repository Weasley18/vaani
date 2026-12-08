export const SESSION_STATES = [
  'IDLE',
  'CONNECTING',
  'RECORDING',
  'PAUSED',
  'RECONNECTING',
  'FINALIZING',
  'COMPLETED',
  'FAILED',
] as const;
export type SessionState = (typeof SESSION_STATES)[number];

const TRANSITIONS: Record<SessionState, readonly SessionState[]> = {
  IDLE: ['CONNECTING'],
  // FINALIZING covers stopping before the engine has answered; IDLE covers a refused microphone.
  CONNECTING: ['RECORDING', 'FINALIZING', 'FAILED', 'IDLE'],
  RECORDING: ['PAUSED', 'RECONNECTING', 'FINALIZING', 'FAILED'],
  PAUSED: ['RECORDING', 'RECONNECTING', 'FINALIZING', 'FAILED'],
  RECONNECTING: ['RECORDING', 'PAUSED', 'FINALIZING', 'FAILED'],
  FINALIZING: ['COMPLETED', 'FAILED'],
  COMPLETED: ['IDLE', 'CONNECTING'],
  FAILED: ['IDLE', 'CONNECTING'],
};

export const canTransition = (from: SessionState, to: SessionState) => TRANSITIONS[from].includes(to);

export function transition(from: SessionState, to: SessionState): SessionState {
  if (!canTransition(from, to)) throw new Error(`Invalid session transition: ${from} -> ${to}`);
  return to;
}

export const isLive = (state: SessionState) =>
  state === 'CONNECTING' ||
  state === 'RECORDING' ||
  state === 'PAUSED' ||
  state === 'RECONNECTING' ||
  state === 'FINALIZING';
