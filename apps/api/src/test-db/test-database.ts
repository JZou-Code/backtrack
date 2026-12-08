import type { Knex } from 'knex';
import { createDatabase, migrateLatest } from '../db/index.ts';

export const DEFAULT_TEST_DATABASE_URL = 'postgres://dota:dota@localhost:5440/dota_test';

export function testDatabaseUrl(env: Readonly<Record<string, string | undefined>>): string {
  const url =
    env.TEST_DATABASE_URL === undefined || env.TEST_DATABASE_URL === ''
      ? DEFAULT_TEST_DATABASE_URL
      : env.TEST_DATABASE_URL;
  if (!databaseName(url).endsWith('_test')) {
    throw new Error('TEST_DATABASE_URL must name a database that ends in _test');
  }
  return url;
}

export function databaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.slice(1));
}

// The same server, on the postgres database that every server has, to create the test one.
export function maintenanceUrl(url: string): string {
  const parsed = new URL(url);
  parsed.pathname = '/postgres';
  return parsed.toString();
}

export async function prepareTestDatabase(url: string): Promise<void> {
  const name = databaseName(url);
  const admin = createDatabase({ databaseUrl: maintenanceUrl(url), maxConnections: 1 });
  try {
    const found: unknown[] = await admin('pg_database').where('datname', name).select('datname');
    if (found.length === 0) await admin.raw('create database ??', [name]);
  } finally {
    await admin.destroy();
  }
  const db = createDatabase({ databaseUrl: url, maxConnections: 1 });
  try {
    await migrateLatest(db);
  } finally {
    await db.destroy();
  }
}

export async function emptyTables(db: Knex): Promise<void> {
  await db.raw(
    'truncate table model_answers, model_runs, match_metrics, match_players, matches, match_jobs, patch_notes, constants_snapshots, patches restart identity',
  );
}
