import type { Knex } from 'knex';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../db/index.ts';
import { emptyTables, testDatabaseUrl } from '../test-db/index.ts';
import { KnexMatchJobRepository, KnexMatchRepository } from './knex-repositories.ts';
import { repositoryContract } from './repository-contract.ts';
import { fixtureRows } from './test-rows.ts';

let db: Knex;

beforeAll(() => {
  db = createDatabase({ databaseUrl: testDatabaseUrl(process.env), maxConnections: 2 });
});

afterAll(async () => {
  await db.destroy();
});

repositoryContract('knex', async () => {
  await emptyTables(db);
  return { matches: new KnexMatchRepository(db), jobs: new KnexMatchJobRepository(db) };
});

describe('knex repositories on Postgres', () => {
  beforeEach(async () => {
    await emptyTables(db);
  });

  it('writes the time series and logs as jsonb arrays', async () => {
    const { match, players } = fixtureRows('match-parsed.json');
    await new KnexMatchRepository(db).save(match, players);

    const rows: unknown = await db('match_players')
      .select(db.raw('jsonb_typeof(gold_t) as gold_t, jsonb_typeof(purchase_log) as purchase_log'))
      .where({ match_id: match.matchId, player_slot: 0 });

    expect(rows).toEqual([{ gold_t: 'array', purchase_log: 'array' }]);
  });

  it('deletes the players when the match is deleted', async () => {
    const { match, players } = fixtureRows('match-parsed.json');
    const repo = new KnexMatchRepository(db);
    await repo.save(match, players);

    await db('matches').where('match_id', match.matchId).delete();

    expect(await repo.listPlayers(match.matchId)).toEqual([]);
    const [count] = await db('match_players').count({ n: '*' });
    expect(Number(count?.n)).toBe(0);
  });

  it('rolls back the match when a player row fails, as one transaction', async () => {
    const { match, players } = fixtureRows('match-parsed.json');
    const broken = { ...players[0], heroId: null } as unknown as (typeof players)[number];

    await expect(new KnexMatchRepository(db).save(match, [broken])).rejects.toThrow();

    expect(await new KnexMatchRepository(db).get(match.matchId)).toBeNull();
  });

  it('keeps one row per match and per player after two saves', async () => {
    const repo = new KnexMatchRepository(db);
    const unparsed = fixtureRows('match-unparsed.json');
    const parsed = fixtureRows('match-parsed.json');

    await repo.save(unparsed.match, unparsed.players);
    await repo.save(parsed.match, parsed.players);

    const [matches] = await db('matches').count({ n: '*' });
    const [players] = await db('match_players').count({ n: '*' });
    expect(Number(matches?.n)).toBe(1);
    expect(Number(players?.n)).toBe(2);
  });

  it('refuses an unknown status at the database too', async () => {
    await expect(
      db('match_jobs').insert({
        match_id: 1,
        status: 'running',
        created_at: new Date(),
        updated_at: new Date(),
      }),
    ).rejects.toThrow(/match_jobs_status_check/);
  });

  it('moves a job through every status in order and stores the times', async () => {
    const jobs = new KnexMatchJobRepository(db);
    const t = (seconds: number) => new Date(Date.parse('2026-12-07T10:00:00Z') + seconds * 1000);
    await jobs.create(1, t(0));

    await jobs.update(
      1,
      { status: 'queued', attempts: 0 },
      { status: 'parse_requested', parseJobId: 709702908, nextCheckAt: t(10) },
      t(0),
    );
    await jobs.update(
      1,
      { status: 'parse_requested', attempts: 0 },
      { attempts: 1, nextCheckAt: t(30) },
      t(10),
    );
    await jobs.update(
      1,
      { status: 'parse_requested', attempts: 1 },
      { parseFinishedAt: t(30), nextCheckAt: t(40) },
      t(30),
    );
    const last = await jobs.update(
      1,
      { status: 'parse_requested', attempts: 1 },
      { status: 'done_unparsed', lastError: 'no data', nextCheckAt: null },
      t(40),
    );

    expect(last).toEqual({
      matchId: 1,
      status: 'done_unparsed',
      parseJobId: 709702908,
      attempts: 1,
      lastError: 'no data',
      nextCheckAt: null,
      parseFinishedAt: t(30),
      createdAt: t(0),
      updatedAt: t(40),
    });
  });
});
