import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SessionMetrics } from '@vaani/shared';
import { segments, usageLedger } from '../../src/db/schema.ts';
import { createTestDatabase } from '../support/database.ts';
import { FakeSarvam, type Fault, type ScriptedUtterance } from '../support/fake-sarvam.ts';
import { startApp } from '../support/harness.ts';

const SCRIPT: ScriptedUtterance[] = [
  {
    startMs: 500,
    endMs: 2500,
    partials: ['आज हम project', 'आज हम product के बारे में'],
    final: 'आज हम product के बारे में discuss करेंगे।',
  },
  { startMs: 4000, endMs: 5500, partials: ['database का'], final: 'Database का performance improve करेंगे।' },
];
const FINALS = SCRIPT.map((utterance) => utterance.final);

let database: Awaited<ReturnType<typeof createTestDatabase>>;
const cleanups: Array<() => Promise<unknown>> = [];

beforeAll(async () => {
  database = await createTestDatabase();
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
afterAll(() => database.drop());

async function setup(options: { faults?: Fault[]; env?: Record<string, string>; timing?: object; pingIntervalMs?: number } = {}) {
  const sarvam = new FakeSarvam(SCRIPT, options.faults);
  cleanups.push(() => sarvam.close());
  const { env, timing, pingIntervalMs } = options;
  const server = await startApp({ db: database.db, sarvam, env, timing, pingIntervalMs });
  cleanups.push(() => server.app.close());
  return { sarvam, ...server, user: await server.guest() };
}

const texts = (session: { segments: Array<{ kind: string; originalText: string }> }) =>
  session.segments.map((segment) => (segment.kind === 'gap' ? '<gap>' : segment.originalText));

describe('recording', () => {
  it('streams interim text, then stores each final once', async () => {
    const { user, sarvam } = await setup();
    const session = await user.createSession({ title: 'Standup', mode: 'codemix', language: 'auto' });
    const recorder = user.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 1300);
    await recorder.waitFor('transcript.partial');
    recorder.sendAudio(1300, 3000);

    const final = await recorder.waitFor('transcript.final');
    const partials = recorder.ofType('transcript.partial');
    expect(partials.map((partial) => partial.text)).toEqual(SCRIPT[0]!.partials);
    expect(new Set(partials.map((partial) => partial.segmentId))).toEqual(new Set([final.segment.id]));
    expect(final.segment).toMatchObject({ seq: 0, originalText: FINALS[0], startMs: 500, endMs: 2500, language: 'hi-IN' });

    // Stored before the recording is over, not at the end.
    expect(texts(await user.getSession(session.id))).toEqual([FINALS[0]]);

    recorder.sendAudio(3000, 6000);
    recorder.send({ type: 'session.stop' });
    const completed = await recorder.waitFor('session.completed');
    expect(completed.session).toMatchObject({ status: 'completed', durationMs: 6000, title: 'Standup' });
    expect(await recorder.closed).toBe(1000);
    expect(texts(await user.getSession(session.id))).toEqual(FINALS);
    expect(sarvam.apiKeys).toEqual(['test-key']);
    expect(sarvam.connections[0]!.searchParams.get('mode')).toBe('codemix');
  });

  it('finalises a sentence that was cut short by pressing stop', async () => {
    const { user } = await setup();
    const session = await user.record(1500);
    expect(texts(session)).toEqual([FINALS[0]]);
  });

  it('records silence without inventing text', async () => {
    const { user } = await setup();
    expect(await user.record(400)).toMatchObject({ segments: [], status: 'completed', durationMs: 400 });
  });

  it('keeps times relative to the recording across a pause', async () => {
    const { user, sarvam } = await setup();
    const session = await user.createSession();
    const recorder = user.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 3000);
    recorder.send({ type: 'session.pause' });
    await recorder.waitFor('session.paused');
    recorder.send({ type: 'session.resume' });
    recorder.sendAudio(3000, 6000);
    await recorder.waitFor('session.resumed');
    recorder.send({ type: 'session.stop' });
    await recorder.waitFor('session.completed');

    const stored = await user.getSession(session.id);
    expect(texts(stored)).toEqual(FINALS);
    expect(stored.segments[1]).toMatchObject({ startMs: 4000, endMs: 5500 });
    expect(sarvam.connections).toHaveLength(2);
    expect(sarvam.audioMs).toBe(6000);
  });

  it('switches mode without interrupting the recording, and keeps the source of a translation', async () => {
    const { user, sarvam } = await setup();
    const session = await user.createSession({ mode: 'transcribe' });
    const recorder = user.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 3000);
    await recorder.waitFor('transcript.final');
    recorder.send({ type: 'mode.set', mode: 'translate' });
    await recorder.waitFor('mode.changed');
    recorder.sendAudio(3000, 6000);
    const second = await recorder.waitFor('transcript.final', (message) => message.segment.seq === 1);
    expect(second.segment).toMatchObject({ mode: 'translate', sourceText: 'database का' });
    recorder.send({ type: 'session.stop' });
    await recorder.waitFor('session.completed');

    const stored = await user.getSession(session.id);
    expect(stored.segments[0]).toMatchObject({ mode: 'transcribe', sourceText: null });
    expect(sarvam.connections).toHaveLength(1);
  });
});

describe('provider failures', () => {
  it('replays the interrupted sentence on a new stream, with nothing lost or repeated', async () => {
    const { user, sarvam } = await setup({ faults: [{ dropAfterMs: 1500 }] });
    const session = await user.createSession();
    const recorder = user.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 1400);
    const interim = await recorder.waitFor('transcript.partial');
    recorder.sendAudio(1400, 1500);
    await recorder.waitFor('session.reconnecting');
    const discarded = await recorder.waitFor('transcript.discarded');
    expect(discarded.segmentId).toBe(interim.segmentId);
    recorder.sendAudio(1500, 6000);
    await recorder.waitFor('session.resumed');
    recorder.send({ type: 'session.stop' });
    await recorder.waitFor('session.completed');

    const stored = await user.getSession(session.id);
    expect(texts(stored)).toEqual(FINALS);
    expect(stored.segments[0]).toMatchObject({ startMs: 500, endMs: 2500 });
    expect(sarvam.connections).toHaveLength(2);
    const metrics = await user.json<SessionMetrics>('GET', `/api/sessions/${session.id}/metrics`);
    expect(metrics).toMatchObject({ providerReconnects: 1, lostAudioMs: 0, audioMs: 6000 });
    // Replayed audio is paid for twice, and reported that way.
    expect(metrics.billedAudioMs).toBeGreaterThan(6000);
  });

  it('does not repeat sentences that were finished before the failure', async () => {
    const { user } = await setup({ faults: [{ dropAfterMs: 4800 }] });
    expect(texts(await user.record(6000))).toEqual(FINALS);
  });

  it('notices a connection that died without being closed', async () => {
    const { user, sarvam } = await setup({ faults: [{ stallAfterMs: 1500 }], pingIntervalMs: 20 });
    const session = await user.createSession();
    const recorder = user.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 2000);
    await recorder.waitFor('session.reconnecting');
    await recorder.waitFor('session.resumed');
    recorder.sendAudio(2000, 6000);
    recorder.send({ type: 'session.stop' });
    await recorder.waitFor('session.completed');
    expect(texts(await user.getSession(session.id))).toEqual(FINALS);
    expect(sarvam.connections).toHaveLength(2);
  });

  it('retries when the provider breaks while finishing', async () => {
    const { user, sarvam } = await setup({ faults: [{ dropAfterMs: 2000 }] });
    expect(texts(await user.record(2000))).toEqual([FINALS[0]]);
    expect(sarvam.connections).toHaveLength(2);
  });

  it('gives up at once when the account is out of credit', async () => {
    const reject = { code: 'insufficient_quota_error', status_code: 402, closeCode: 1003 };
    const { user, sarvam } = await setup({ faults: [{ reject }, { reject }] });
    const session = await user.createSession();
    const recorder = user.connect(session.id);
    expect(await recorder.waitFor('session.error')).toMatchObject({ code: 'provider_quota', fatal: true });
    expect(sarvam.connections).toHaveLength(1);
    expect((await user.getSession(session.id)).status).toBe('failed');
  });

  it('keeps what was transcribed and marks the rest when the provider never comes back', async () => {
    const down = { reject: { code: 'internal_server_error', status_code: 500, closeCode: 1011 } };
    const { user } = await setup({ faults: [{ dropAfterMs: 4800 }, down, down, down, down] });
    const session = await user.createSession();
    const recorder = user.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 5000);
    expect(await recorder.waitFor('session.error')).toMatchObject({ code: 'provider_unavailable', fatal: true });

    const stored = await user.getSession(session.id);
    expect(stored.status).toBe('interrupted');
    expect(texts(stored)).toEqual([FINALS[0], '<gap>']);
    expect(stored.segments[1]!.endMs).toBe(5000);
    expect(stored.segments[1]!.startMs).toBeLessThanOrEqual(4000);
  });
});

describe('browser disconnects', () => {
  it('continues the same sentence after a reconnect, ignoring audio it already has', async () => {
    const { user, sarvam } = await setup();
    const session = await user.createSession();
    const first = user.connect(session.id);
    await first.waitFor('session.started');
    first.sendAudio(0, 1500);
    await first.waitFor('audio.received', (message) => message.received === 15);
    first.drop();

    const second = user.connect(session.id);
    const started = await second.waitFor('session.started');
    expect(started.nextAudioSeq).toBe(15);
    second.sendAudio(1000, 6000);
    second.send({ type: 'session.stop' });
    await second.waitFor('session.completed');
    expect(texts(await user.getSession(session.id))).toEqual(FINALS);
    expect(sarvam.connections).toHaveLength(1);
    expect(sarvam.audioMs).toBe(6000);
  });

  it('marks audio the browser could not keep', async () => {
    const { user } = await setup();
    const session = await user.createSession();
    const recorder = user.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 3000);
    recorder.sendAudio(3500, 6000);
    recorder.send({ type: 'session.stop' });
    await recorder.waitFor('session.completed');
    const stored = await user.getSession(session.id);
    expect(texts(stored)).toEqual([FINALS[0], '<gap>', FINALS[1]]);
    expect(stored.segments[1]).toMatchObject({ startMs: 3000, endMs: 3500 });
    expect(stored.segments[2]).toMatchObject({ startMs: 4000, endMs: 5500 });
  });

  it('finishes the recording when the browser does not return', async () => {
    const { user } = await setup({ timing: { clientGraceMs: 50 } });
    const session = await user.createSession();
    const recorder = user.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 1500);
    await recorder.waitFor('audio.received', (message) => message.received === 15);
    recorder.drop();
    await expect.poll(async () => (await user.getSession(session.id)).status).toBe('interrupted');
    expect(texts(await user.getSession(session.id))).toEqual([FINALS[0]]);
  });

  it('picks the recording up again on another instance after a restart', async () => {
    const { user, app, sarvam } = await setup();
    const session = await user.createSession();
    const first = user.connect(session.id);
    await first.waitFor('session.started');
    first.sendAudio(0, 3000);
    await first.waitFor('transcript.final');
    await app.close();
    expect(await first.closed).toBe(1012);

    const restarted = await startApp({ db: database.db, sarvam });
    cleanups.push(() => restarted.app.close());
    Object.assign(user, { host: restarted.host });
    const second = user.connect(session.id);
    const started = await second.waitFor('session.started');
    expect(started.segments.map((segment) => segment.originalText)).toEqual([FINALS[0]]);
    second.sendAudio(started.nextAudioSeq * 100, 6000);
    second.send({ type: 'session.stop' });
    await second.waitFor('session.completed');
    expect(await user.getSession(session.id)).toMatchObject({ status: 'completed', durationMs: 6000 });
    expect(texts(await user.getSession(session.id))).toEqual(FINALS);
  });

  it('recovers from a crash by resending whatever was not stored', async () => {
    const { user, sarvam } = await setup();
    const session = await user.createSession();
    const first = user.connect(session.id);
    await first.waitFor('session.started');
    first.sendAudio(0, 4800);
    await first.waitFor('transcript.partial', (message) => message.seq === 1);

    // A second instance on the same database, while the first never gets to shut down.
    const replacement = await startApp({ db: database.db, sarvam });
    cleanups.push(() => replacement.app.close());
    Object.assign(user, { host: replacement.host });
    const second = user.connect(session.id);
    const started = await second.waitFor('session.started');
    expect(texts(started)).toEqual([FINALS[0]]);
    expect(started.nextAudioSeq).toBeGreaterThanOrEqual(25);
    expect(started.nextAudioSeq).toBeLessThanOrEqual(40);
    second.sendAudio(started.nextAudioSeq * 100, 6000);
    second.send({ type: 'session.stop' });
    await second.waitFor('session.completed');
    expect(texts(await user.getSession(session.id))).toEqual(FINALS);
  });

  it('never tells the browser to forget audio that is not stored yet', async () => {
    const { user } = await setup();
    const session = await user.createSession();
    const recorder = user.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 2000);
    await recorder.waitFor('audio.received', (message) => message.received === 20);
    // The sentence that began at 0.5 s is still open, so nothing after it may be committed.
    await new Promise((resolve) => setTimeout(resolve, 100));
    recorder.sendAudio(2000, 2100);
    const last = await recorder.waitFor('audio.received', (message) => message.received === 21);
    expect(last.committed).toBeLessThanOrEqual(5);
  });
});

describe('limits', () => {
  it('ends the recording at the maximum length', async () => {
    const { user } = await setup({ env: { MAX_RECORDING_MINUTES: '0.05' } });
    const session = await user.createSession();
    const recorder = user.connect(session.id);
    expect((await recorder.waitFor('session.started')).maxDurationMs).toBe(3000);
    recorder.sendAudio(0, 5000);
    expect(await recorder.waitFor('session.completed')).toMatchObject({ reason: 'max_duration', session: { durationMs: 3000 } });
  });

  it('still counts a deleted recording towards the daily allowance', async () => {
    const { user } = await setup({ env: { USER_DAILY_MINUTES: '0.05' } });
    const session = await user.record(5000);
    expect(session.durationMs).toBe(3000);
    expect((await user.request('DELETE', `/api/sessions/${session.id}`)).status).toBe(204);
    const recorder = user.connect((await user.createSession()).id);
    expect(await recorder.waitFor('session.error')).toMatchObject({ code: 'usage_limit', fatal: true });
  });

  it('applies the site-wide allowance to new visitors too', async () => {
    await database.db.delete(usageLedger);
    const { user, guest } = await setup({ env: { GLOBAL_DAILY_MINUTES: '0.05' } });
    await user.record(3000);
    const other = await guest();
    const recorder = other.connect((await other.createSession()).id);
    expect(await recorder.waitFor('session.error')).toMatchObject({ code: 'usage_limit' });
  });

  it('limits how many recordings run at once', async () => {
    const { user, guest } = await setup({ env: { MAX_CONCURRENT_SESSIONS: '1' } });
    const first = user.connect((await user.createSession()).id);
    await first.waitFor('session.started');
    const sameUser = user.connect((await user.createSession()).id);
    expect(await sameUser.waitFor('session.error')).toMatchObject({ code: 'already_recording' });
    const other = await guest();
    const second = other.connect((await other.createSession()).id);
    expect(await second.waitFor('session.error')).toMatchObject({ code: 'server_busy' });
  });

  it('refuses audio sent much faster than anyone can speak', async () => {
    const { user } = await setup();
    const recorder = user.connect((await user.createSession()).id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 80_000);
    expect(await recorder.waitFor('session.error')).toMatchObject({ code: 'audio_too_fast', fatal: true });
  });
});

describe('connection security', () => {
  it('rejects another site, a missing cookie and someone else’s recording', async () => {
    const { user, guest } = await setup();
    const session = await user.createSession();
    expect(await user.connect(session.id, { origin: 'https://evil.example' }).closed).toBe(1006);
    expect(await user.connect(session.id, { cookie: '' }).closed).toBe(4401);
    const intruder = (await guest()).connect(session.id);
    expect(await intruder.waitFor('session.error')).toMatchObject({ code: 'session_not_found' });
  });

  it('closes on malformed input', async () => {
    const { user } = await setup();
    for (const payload of ['{"type":"nope"}', 'not json', new Uint8Array(12)]) {
      const recorder = user.connect((await user.createSession()).id);
      await recorder.waitFor('session.started');
      recorder.sendRaw(payload);
      expect(await recorder.closed).toBe(4400);
    }
  });
});

describe('database guarantees', () => {
  it('has no duplicate positions after all of the above', async () => {
    const rows = await database.db.select({ sessionId: segments.sessionId, seq: segments.seq }).from(segments);
    expect(new Set(rows.map((row) => `${row.sessionId}:${row.seq}`)).size).toBe(rows.length);
  });
});
