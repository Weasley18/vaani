import { buildApp } from './app.ts';
import { loadEnv } from './config/env.ts';
import { createDatabase } from './db/client.ts';
import { runMigrations } from './db/migrate.ts';
import { createProviders } from './transcription/providers/index.ts';

const env = loadEnv();
await runMigrations(env.DATABASE_URL);

const { db, pool } = createDatabase(env.DATABASE_URL);
const providers = createProviders(env);
const app = await buildApp({
  env,
  db,
  providers,
  logger: {
    level: env.LOG_LEVEL,
    ...(env.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' } } : {}),
  },
});

// An idle connection dropped by the database is replaced on the next query.
pool.on('error', (error) => app.log.warn({ err: error }, 'idle database connection failed'));
app.addHook('onClose', () => pool.end());

if (!providers.has(env.DEFAULT_PROVIDER)) {
  app.log.warn({ provider: env.DEFAULT_PROVIDER }, 'the default speech engine is not configured; recording will not work');
}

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
