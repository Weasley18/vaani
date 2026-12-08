import { describe, expect, it } from 'vitest';
import { SESSION_STATES, canTransition, isLive, transition } from '../src/index.ts';

describe('session state machine', () => {
  it('allows a recording to pause, drop, recover and finish', () => {
    const path = ['CONNECTING', 'RECORDING', 'PAUSED', 'RECORDING', 'RECONNECTING', 'RECORDING', 'FINALIZING', 'COMPLETED'] as const;
    expect(path.reduce(transition, 'IDLE')).toBe('COMPLETED');
  });

  it('rejects transitions that would skip finalising or revive a finished recording', () => {
    expect(() => transition('RECORDING', 'COMPLETED')).toThrow('RECORDING -> COMPLETED');
    expect(() => transition('COMPLETED', 'RECORDING')).toThrow();
    expect(() => transition('FINALIZING', 'PAUSED')).toThrow();
  });

  it('can fail from every live state, so no recording can get stuck', () => {
    for (const state of SESSION_STATES.filter(isLive)) expect(canTransition(state, 'FAILED')).toBe(true);
  });
});
