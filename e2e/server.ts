import { fileURLToPath } from 'node:url';
import { buildApp } from '../apps/server/src/app.ts';
import { loadEnv } from '../apps/server/src/config/env.ts';
import { createSarvamProvider } from '../apps/server/src/transcription/providers/sarvam.ts';
import { createTestDatabase } from '../apps/server/test/support/database.ts';
import { FakeSarvam } from '../apps/server/test/support/fake-sarvam.ts';

/** The production server and web build on a throwaway database, with a scripted speech engine. */
const sarvam = new FakeSarvam([
  {
    startMs: 800,
    endMs: 3200,
    partials: ['आज हम बैकएंड', 'आज हम बैकएंड आर्किटेक्चर', 'आज हम बैकएंड आर्किटेक्चर डिस्कस करेंगे'],
    final: 'आज हम backend architecture discuss करेंगे।',
  },
  {
    startMs: 4200,
    endMs: 6400,
    partials: ['और डेटाबेस', 'और डेटाबेस का परफॉर्मेंस'],
    final: 'और database का performance improve करेंगे।',
  },
  {
    startMs: 7400,
    endMs: 60_000,
    partials: ['So the first', 'So the first step is to', 'So the first step is to measure', 'So the first step is to measure the slow queries'],
    final: 'So the first step is to measure the slow queries.',
    language: 'en-IN',
  },
]);
const { db, drop } = await createTestDatabase();
const env = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL: 'unused',
  SARVAM_API_KEY: 'test-key',
  SARVAM_WS_URL: await sarvam.url(),
  WEB_DIST: fileURLToPath(new URL('../apps/web/dist', import.meta.url)),
  GUESTS_PER_HOUR_PER_IP: '1000',
  MAX_CONCURRENT_SESSIONS: '20',
  GLOBAL_DAILY_MINUTES: '600',
  GLOBAL_MONTHLY_MINUTES: '600',
});
const app = await buildApp({ env, db, provider: createSarvamProvider(env) });
await app.listen({ host: '127.0.0.1', port: Number(process.env.PORT ?? 4100) });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await sarvam.close();
    await drop();
    process.exit(0);
  });
}
