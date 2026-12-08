import type { Knex } from 'knex';
import { afterAll, beforeAll } from 'vitest';
import { createDatabase } from '../../db/index.ts';
import { KnexMatchRepository } from '../../matches/index.ts';
import { emptyTables, testDatabaseUrl } from '../../test-db/index.ts';
import { runRepositoryContract } from './repository-contract.ts';
import { KnexModelAnswerRepository, KnexModelRunRepository } from './repository.ts';

let db: Knex;

beforeAll(() => {
  db = createDatabase({ databaseUrl: testDatabaseUrl(process.env), maxConnections: 2 });
});

afterAll(async () => {
  await db.destroy();
});

runRepositoryContract('knex', async () => {
  await emptyTables(db);
  return {
    matches: new KnexMatchRepository(db),
    runs: new KnexModelRunRepository(db),
    answers: new KnexModelAnswerRepository(db),
  };
});
