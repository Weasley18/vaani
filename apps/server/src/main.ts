import { buildApp } from './app.ts';
import { loadEnv } from './config/env.ts';
import { createDatabase } from './db/client.ts';
import { runMigrations } from './db/migrate.ts';
import { createSarvamProvider } from './transcription/providers/sarvam.ts';

const env = loadEnv();
await runMigrations(env.DATABASE_URL);

const { db, pool } = createDatabase(env.DATABASE_URL);
const provider = createSarvamProvider(env);
const app = await buildApp({
  env,
  db,
  provider,
  logger: {
    level: env.LOG_LEVEL,
    ...(env.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' } } : {}),
  },
});

// An idle connection dropped by the database is replaced on the next query.
pool.on('error', (error) => app.log.warn({ err: error }, 'idle database connection failed'));
app.addHook('onClose', () => pool.end());

if (!provider) app.log.warn('SARVAM_API_KEY is not set; recording will not work');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'shutting down');
    app.close().then(
      () => process.exit(0),
      (error) => {
        app.log.error({ err: error }, 'shutdown failed');
        process.exit(1);
      },
    );
  });
}

await app.listen({ host: env.HOST, port: env.PORT });
