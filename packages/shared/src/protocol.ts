import type { Segment, SessionSummary } from './api.ts';
import type { TranscriptionMode } from './modes.ts';

export const LIVE_ERROR_CODES = [
  'session_not_found',
  'session_not_resumable',
  'already_recording',
  'server_busy',
  'usage_limit',
  'provider_auth',
  'provider_quota',
  'provider_unavailable',
  'provider_rejected',
  'invalid_message',
  'audio_too_fast',
  'storage_failed',
  'internal',
] as const;
export type LiveErrorCode = (typeof LIVE_ERROR_CODES)[number];

export type StopReason = 'user' | 'max_duration' | 'usage_limit' | 'idle' | 'client_lost' | 'shutdown';

export type ServerMessage =
  | {
      type: 'session.started';
      session: SessionSummary;
      paused: boolean;
      /** First audio chunk the server still needs; the browser resends from here after a reconnect. */
      nextAudioSeq: number;
      segments: Segment[];
      /** The server ends the recording when it reaches this length. */
      maxDurationMs: number;
    }
  /** `committed` audio is transcribed and stored, so the browser can stop holding on to it. */
  | { type: 'audio.received'; received: number; committed: number }
  | { type: 'speech.started' }
  | { type: 'speech.ended' }
  | { type: 'transcript.partial'; segmentId: string; seq: number; text: string; language: string | null }
  | { type: 'transcript.final'; segment: Segment }
  /** The interim segment will never be finalised (empty result, or superseded after a reconnect). */
  | { type: 'transcript.discarded'; segmentId: string }
  | { type: 'mode.changed'; mode: TranscriptionMode }
  | { type: 'session.paused' }
  | { type: 'session.resumed' }
  | { type: 'session.reconnecting' }
  | { type: 'session.finalizing'; reason: StopReason }
  | { type: 'session.completed'; session: SessionSummary; reason: StopReason }
  | { type: 'session.error'; code: LiveErrorCode; message: string; fatal: boolean }
  | { type: 'pong'; sentAt: number };

/** Close codes in the private 4000 range, so the browser knows whether reconnecting can help. */
export const CLOSE_CODES = { normal: 1000, rejected: 4400, unauthorized: 4401, replaced: 4409 } as const;

/** How long the server keeps a recording open after its browser disappears. */
export const RECONNECT_GRACE_MS = 45_000;
