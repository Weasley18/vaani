import { describe, expect, it } from 'vitest';
import {
  errorFromClose,
  errorFromMessage,
  parseSarvamMessage,
} from '../../src/transcription/providers/sarvam-messages.ts';

const error = (code: string, status_code?: number) =>
  errorFromMessage({ event: 'error', code, message: 'm', is_fatal: true, status_code });

describe('parseSarvamMessage', () => {
  it('reads a final transcript with timestamps as numbers or strings', () => {
    const base = { event: 'transcript.final', utterance_idx: 2, text: 'मेरा phone number', language: 'hi-IN' };
    expect(parseSarvamMessage(JSON.stringify({ ...base, start_s: 1.25, end_s: '3.5' }))).toMatchObject({
      utterance_idx: 2,
      text: 'मेरा phone number',
      start_s: 1.25,
      end_s: 3.5,
    });
  });

  it('accepts a final without language or timestamps', () => {
    expect(parseSarvamMessage('{"event":"transcript.final","utterance_idx":0,"text":"ok"}')).toMatchObject({ text: 'ok' });
  });

  it('ignores unknown events, malformed payloads and invalid JSON', () => {
    expect(parseSarvamMessage('{"event":"something.new"}')).toBeNull();
    expect(parseSarvamMessage('{"event":"transcript.partial","text":"no index"}')).toBeNull();
    expect(parseSarvamMessage('not json')).toBeNull();
  });

  it('understands the rejection the live API sends for a bad key', () => {
    // Captured from wss://api.sarvam.ai/speech-to-text-realtime/ws
    const raw =
      '{"event":"error","code":"invalid_subscription_key","message":"Invalid subscription key. Visit the API Dashboard to review and manage your subscription.","is_fatal":true,"status_code":401}';
    const message = parseSarvamMessage(raw);
    expect(message?.event === 'error' && errorFromMessage(message).kind).toBe('auth');
  });
});

describe('error classification', () => {
  it('never retries what retrying cannot fix', () => {
    expect(error('insufficient_quota_error', 402)).toMatchObject({ kind: 'quota', retryable: false });
    expect(error('seat_budget_exhausted_error', 429)).toMatchObject({ kind: 'quota', retryable: false });
    expect(error('invalid_model', 400)).toMatchObject({ kind: 'rejected', retryable: false });
    expect(errorFromClose(1003, '').retryable).toBe(false);
    expect(errorFromClose(4000, 'unsupported language').retryable).toBe(false);
  });

  it('retries transient failures', () => {
    expect(error('rate_limit_exceeded_error', 429).retryable).toBe(true);
    expect(error('internal_server_error', 500).retryable).toBe(true);
    expect(errorFromClose(1011, '').retryable).toBe(true);
    expect(errorFromClose(1006, '').retryable).toBe(true);
  });
});
