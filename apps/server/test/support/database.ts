import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createDatabase } from '../../src/db/client.ts';
import { runMigrations } from '../../src/db/migrate.ts';

const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgres://vaani:vaani@localhost:5445/vaani';

/** A freshly migrated database per test file, so files can run in parallel. */
export async function createTestDatabase() {
  const name = `vaani_test_${randomUUID().replaceAll('-', '')}`;
  await asAdmin(`create database ${name}`);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  await runMigrations(url.toString());
  const { db, pool } = createDatabase(url.toString());
  return {
    db,
    pool,
    url: url.toString(),
    async drop() {
      await pool.end();
      await asAdmin(`drop database ${name} with (force)`);
    },
  };
}

async function asAdmin(statement: string) {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}
