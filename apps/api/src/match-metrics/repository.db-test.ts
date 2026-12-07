import type { Knex } from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from '../db/index.ts';
import { KnexMatchRepository } from '../matches/index.ts';
import { emptyTables, testDatabaseUrl } from '../test-db/index.ts';
import { KnexMatchMetricsRepository } from './repository.ts';
import { metricsRepositoryContract } from './repository-contract.ts';

let db: Knex;

beforeAll(() => {
  db = createDatabase({ databaseUrl: testDatabaseUrl(process.env), maxConnections: 2 });
});

afterAll(async () => {
  await db.destroy();
});

metricsRepositoryContract('knex', async () => {
  await emptyTables(db);
  return { matches: new KnexMatchRepository(db), metrics: new KnexMatchMetricsRepository(db) };
});

describe('knex match metrics on Postgres', () => {
  it('stores the metrics as a jsonb object and deletes them with the match', async () => {
    await emptyTables(db);
    await db('matches').insert({
      match_id: 1,
      start_time: new Date(0),
      duration_seconds: 1,
      radiant_win: true,
      game_mode: 22,
      lobby_type: 7,
      is_parsed: true,
      raw_blob_key: 'k.json',
      fetched_at: new Date(0),
    });
    await db('match_metrics').insert({
      match_id: 1,
      metrics_version: 1,
      computed_at: new Date(0),
      metrics: JSON.stringify({ metricsVersion: 1, matchId: 1 }),
    });

    const rows: unknown = await db('match_metrics').select(db.raw('jsonb_typeof(metrics) as type'));
    expect(rows).toEqual([{ type: 'object' }]);

    await db('matches').where('match_id', 1).delete();
    const [count] = await db('match_metrics').count({ n: '*' });
    expect(Number(count?.n)).toBe(0);
  });
});
