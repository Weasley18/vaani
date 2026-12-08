import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppConfig, PerformanceReport, Revision, SessionDetail, SessionPage } from '@vaani/shared';
import { sessionAudio, transcriptRowsFor } from '../support/rows.ts';
import { createTestDatabase } from '../support/database.ts';
import { FakeSarvam } from '../support/fake-sarvam.ts';
import { startApp, type Guest } from '../support/harness.ts';

const sarvam = new FakeSarvam([
  { startMs: 500, endMs: 1500, partials: ['आज हम'], final: 'आज हम backend architecture discuss करेंगे।' },
  { startMs: 2500, endMs: 3500, partials: ['and'], final: 'And improve the database by 100%.', language: 'en-IN' },
]);
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let server: Awaited<ReturnType<typeof startApp>>;
let user: Guest;

beforeAll(async () => {
  database = await createTestDatabase();
  server = await startApp({ db: database.db, sarvam });
  user = await server.guest();
});
afterAll(async () => {
  await server.app.close();
  await sarvam.close();
  await database.drop();
});

const errorCode = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code;

describe('guest sessions', () => {
  it('sets a cookie scripts cannot read and reuses the guest behind it', async () => {
    const origin = `http://${server.host}`;
    const created = await fetch(`${origin}/api/guest`, { method: 'POST', headers: { origin } });
    const cookie = created.headers.getSetCookie()[0]!;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    const again = await fetch(`${origin}/api/guest`, { method: 'POST', headers: { origin, cookie: cookie.split(';')[0]! } });
    expect(again.headers.getSetCookie()).toEqual([]);
    expect((await again.json()) as AppConfig).toMatchObject({ engines: [{ id: 'sarvam', model: 'saaras:v4' }] });
  });

  it('turns away requests without a guest or from another site', async () => {
    const anonymous = await fetch(`http://${server.host}/api/sessions`);
    expect(anonymous.status).toBe(401);
    const crossSite = await user.request('POST', '/api/sessions', {}, { origin: 'https://evil.example' });
    expect([crossSite.status, await errorCode(crossSite)]).toEqual([403, 'cross_origin']);
  });
});

describe('recordings', () => {
  it('can be created, read, renamed and deleted', async () => {
    const session = await user.record(4000, { title: 'Planning' });
    expect(session.segments.map((segment) => segment.language)).toEqual(['hi-IN', 'en-IN']);

    const renamed = await user.json<SessionDetail>('PATCH', `/api/sessions/${session.id}`, { title: '  योजना बैठक ' });
    expect(renamed.title).toBe('योजना बैठक');

    expect((await user.request('DELETE', `/api/sessions/${session.id}`)).status).toBe(204);
    expect((await user.request('GET', `/api/sessions/${session.id}`)).status).toBe(404);
    expect(await transcriptRowsFor(database.db, session.id)).toBe(0);
  });

  it('validates input', async () => {
    const session = await user.record(400);
    const invalid: Array<[string, string, unknown?]> = [
      ['POST', '/api/sessions', { mode: 'shouting' }],
      ['PATCH', `/api/sessions/${session.id}`, { title: '   ' }],
      ['GET', '/api/sessions/not-a-uuid'],
      ['GET', '/api/sessions?pageSize=5000'],
      ['GET', `/api/sessions/${session.id}/export?format=docx`],
    ];
    for (const [method, path, body] of invalid) {
      const response = await user.request(method, path, body);
      expect([path, response.status, await errorCode(response)]).toEqual([path, 400, 'invalid_request']);
    }
  });

  it('are invisible to other guests', async () => {
    const session = await user.record(2000);
    const segment = session.segments[0]!;
    const other = await server.guest();
    const attempts: Array<[string, string, unknown?]> = [
      ['GET', ''],
      ['PATCH', '', { title: 'mine now' }],
      ['DELETE', ''],
      ['GET', '/segments'],
      ['PATCH', `/segments/${segment.id}`, { text: 'changed' }],
      ['GET', '/revisions'],
      ['GET', '/export'],
      ['GET', '/metrics'],
      ['GET', '/audio'],
    ];
    for (const [method, path, body] of attempts) {
      const response = await other.request(method, `/api/sessions/${session.id}${path}`, body);
      expect([method, path, response.status]).toEqual([method, path, 404]);
    }
    expect((await other.json<SessionPage>('GET', '/api/sessions')).total).toBe(0);
    expect((await user.getSession(session.id)).segments[0]!.editedText).toBeNull();
  });

  it('cannot be deleted or edited while recording', async () => {
    const guest = await server.guest();
    const session = await guest.createSession();
    const recorder = guest.connect(session.id);
    await recorder.waitFor('session.started');
    recorder.sendAudio(0, 2000);
    const { segment } = await recorder.waitFor('transcript.final');
    const remove = await guest.request('DELETE', `/api/sessions/${session.id}`);
    const edit = await guest.request('PATCH', `/api/sessions/${session.id}/segments/${segment.id}`, { text: 'x' });
    expect([remove.status, edit.status]).toEqual([409, 409]);
    recorder.send({ type: 'session.stop' });
    await recorder.waitFor('session.completed');
  });
});

describe('history', () => {
  it('searches, filters, sorts and pages', async () => {
    const guest = await server.guest();
    const list = (query = '') => guest.json<SessionPage>('GET', `/api/sessions?${query}`);
    const titles = async (query: string) => (await list(query)).items.map((item) => item.title);
    await guest.record(2000, { title: 'Alpha', mode: 'codemix' });
    await guest.record(4000, { title: 'beta_notes', mode: 'translate' });
    await guest.record(400, { title: 'Gamma 50%', mode: 'codemix' });
    await guest.createSession({ title: 'Never started' });

    expect(await titles('')).toEqual(['Gamma 50%', 'beta_notes', 'Alpha']);
    expect(await titles('sort=longest')).toEqual(['beta_notes', 'Alpha', 'Gamma 50%']);
    expect(await titles('sort=title')).toEqual(['Alpha', 'beta_notes', 'Gamma 50%']);
    expect(await titles('mode=codemix&sort=oldest')).toEqual(['Alpha', 'Gamma 50%']);
    expect(await titles('status=failed')).toEqual([]);

    const search = (q: string) => titles(new URLSearchParams({ q, sort: 'oldest' }).toString());
    expect(await search('करेंगे')).toEqual(['Alpha', 'beta_notes']);
    expect(await search('IMPROVE')).toEqual(['beta_notes']);
    expect(await search('gamma')).toEqual(['Gamma 50%']);
    // Wildcards in a query are ordinary characters.
    expect(await search('50%')).toEqual(['Gamma 50%']);
    expect(await search('a_n')).toEqual(['beta_notes']);

    const match = await list(new URLSearchParams({ q: 'improve' }).toString());
    expect(match.items[0]!.preview).toBe('And improve the database by 100%.');
    expect(await list('page=2&pageSize=2')).toMatchObject({ total: 3, page: 2, items: [{ title: 'Alpha' }] });
  });

  it('finds a letter however it was typed', async () => {
    const guest = await server.guest();
    const session = await guest.record(2000);
    // फ़ as one code point in the edit, and as फ plus a nukta in the query.
    await guest.json('PATCH', `/api/sessions/${session.id}/segments/${session.segments[0]!.id}`, { text: 'फ़ोन करो' });
    const found = await guest.json<SessionPage>('GET', `/api/sessions?q=${encodeURIComponent('फ़ोन')}`);
    expect(found.total).toBe(1);
  });
});

describe('editing and revisions', () => {
  it('keeps the original, groups a burst of edits, and restores any version', async () => {
    const session = await user.record(4000);
    const [first, second] = session.segments;
    const edit = (segmentId: string, text: string) =>
      user.json('PATCH', `/api/sessions/${session.id}/segments/${segmentId}`, { text });
    const revisions = () => user.json<Revision[]>('GET', `/api/sessions/${session.id}/revisions`);
    const currentText = async () => (await user.getSession(session.id)).segments.map((s) => s.editedText ?? s.originalText);
    const restore = (revision: Revision) =>
      user.json('POST', `/api/sessions/${session.id}/revisions/${revision.id}/restore`);
    const original = [first!.originalText, second!.originalText];

    expect(await revisions()).toEqual([]);
    await edit(first!.id, 'One');
    await edit(first!.id, 'One, revised');
    await edit(second!.id, 'Two');
    expect((await revisions()).map((r) => [r.version, r.kind])).toEqual([[1, 'edit'], [0, 'original']]);
    expect((await user.getSession(session.id)).segments[0]!.originalText).toBe(first!.originalText);

    await restore((await revisions()).at(-1)!);
    expect(await currentText()).toEqual(original);
    expect((await user.getSession(session.id)).segments[0]!.editedText).toBeNull();

    await restore((await revisions()).find((r) => r.version === 1)!);
    expect(await currentText()).toEqual(['One, revised', 'Two']);
    expect((await revisions()).map((r) => r.kind)).toEqual(['restore', 'restore', 'edit', 'original']);
  });

  it('numbers versions correctly when edits arrive together', async () => {
    const session = await user.record(4000);
    await Promise.all(
      session.segments.map((segment, i) =>
        user.json('PATCH', `/api/sessions/${session.id}/segments/${segment.id}`, { text: `Edit ${i}` }),
      ),
    );
    const [latest] = await user.json<Revision[]>('GET', `/api/sessions/${session.id}/revisions`);
    const content = await user.json<Array<{ text: string }>>('GET', `/api/sessions/${session.id}/revisions/${latest!.id}`);
    expect(content.map((segment) => segment.text)).toEqual(['Edit 0', 'Edit 1']);
  });
});

describe('export', () => {
  it('produces text, JSON and subtitles, edited or original', async () => {
    const session = await user.record(4000, { title: 'बैठक: “Q3”' });
    await user.json('PATCH', `/api/sessions/${session.id}/segments/${session.segments[1]!.id}`, { text: 'Edited.' });
    const download = (query: string) => user.request('GET', `/api/sessions/${session.id}/export?${query}`);

    const text = await download('format=txt');
    expect(text.headers.get('content-disposition')).toContain(`filename*=UTF-8''${encodeURIComponent('बैठक  “Q3”.txt')}`);
    expect(await text.text()).toContain('[00:02] Edited.');
    expect(await (await download('format=txt&version=original')).text()).toContain('improve the database by 100%.');
    expect(await (await download('format=srt')).text()).toBe(
      `1\n00:00:00,500 --> 00:00:01,500\n${session.segments[0]!.originalText}\n\n2\n00:00:02,500 --> 00:00:03,500\nEdited.\n`,
    );
    expect(await (await download('format=json')).json()).toMatchObject({ segments: [{ startMs: 500 }, { text: 'Edited.' }] });
  });

  it('refuses subtitles when there is nothing to time', async () => {
    const session = await user.record(400);
    const response = await user.request('GET', `/api/sessions/${session.id}/export?format=srt`);
    expect([response.status, await errorCode(response)]).toEqual([409, 'timestamps_unavailable']);
  });
});

describe('audio', () => {
  it('is kept only when asked for, can be seeked, and goes with the recording', async () => {
    const without = await user.record(2000);
    expect(without.hasAudio).toBe(false);
    expect((await user.request('GET', `/api/sessions/${without.id}/audio`)).status).toBe(404);

    const session = await user.record(12_300, { keepAudio: true });
    expect(session.hasAudio).toBe(true);
    const path = `/api/sessions/${session.id}/audio`;
    const whole = Buffer.from(await (await user.request('GET', path)).arrayBuffer());
    expect(whole.length).toBe(44 + 12_300 * 32);
    expect(whole.toString('latin1', 0, 4) + whole.readUInt32LE(40)).toBe(`RIFF${12_300 * 32}`);
    // Chunk 105 is in the second stored block; its first sample identifies it.
    const offset = 44 + 105 * 3200;
    const part = await user.request('GET', path, undefined, { range: `bytes=${offset}-${offset + 1}` });
    expect([part.status, part.headers.get('content-range')]).toEqual([206, `bytes ${offset}-${offset + 1}/${whole.length}`]);
    expect(Buffer.from(await part.arrayBuffer()).readUInt16LE(0)).toBe(106);
    const across = await user.request('GET', path, undefined, { range: `bytes=40-${44 + 320_010}` });
    expect(Buffer.from(await across.arrayBuffer()).equals(whole.subarray(40, 44 + 320_011))).toBe(true);
    expect((await user.request('GET', path, undefined, { range: `bytes=${whole.length}-` })).status).toBe(416);

    await user.request('DELETE', `/api/sessions/${session.id}`);
    expect(await sessionAudio(database.db, session.id)).toBe(0);
  });
});

describe('performance report', () => {
  it('adds up what was measured for this guest only', async () => {
    const guest = await server.guest();
    await guest.record(4000);
    await guest.record(2000);
    const report = await guest.json<PerformanceReport>('GET', '/api/performance');
    expect(report.totals).toMatchObject({ sessions: 2, audioMs: 6000, billedAudioMs: 6000, lostAudioMs: 0 });
    expect(report.totals.estimatedCostInr).toBeCloseTo(0.1 * 0.49, 5);
    expect(report.latency).toMatchObject([{ provider: 'sarvam', utterances: 3 }]);
    expect(report.latency[0]!.finalizationP50Ms).toBeGreaterThanOrEqual(0);
    expect(report.recent).toHaveLength(2);
  });
});

describe('health', () => {
  it('reports liveness and readiness without a guest', async () => {
    expect((await fetch(`http://${server.host}/health`)).status).toBe(200);
    expect((await fetch(`http://${server.host}/ready`)).status).toBe(200);
  });
});
