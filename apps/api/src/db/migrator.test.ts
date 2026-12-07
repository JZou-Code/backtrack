import type { Knex } from 'knex';
import { describe, expect, it, vi } from 'vitest';
import { StaticMigrationSource } from './migration-source.ts';
import { migrateLatest, rollbackLatestBatch } from './migrator.ts';

function fakeDb(result: unknown) {
  type Run = (config: Knex.MigratorConfig) => Promise<unknown>;
  const latest = vi.fn<Run>(() => Promise.resolve(result));
  const rollback = vi.fn<Run>(() => Promise.resolve(result));
  const db = { migrate: { latest, rollback } } as unknown as Knex;
  return { db, latest, rollback };
}

describe('migrateLatest', () => {
  it('runs knex with the static source and returns the batch and names', async () => {
    const { db, latest } = fakeDb([1, ['20261207_01_matches', '20261207_02_match_jobs']]);
    const source = new StaticMigrationSource();

    const run = await migrateLatest(db, source);

    expect(run).toEqual({
      batch: 1,
      migrations: ['20261207_01_matches', '20261207_02_match_jobs'],
    });
    expect(latest.mock.calls[0]?.[0]).toEqual({
      migrationSource: source,
      tableName: 'knex_migrations',
    });
  });

  it('passes no folder, so knex does not fall back to reading one', async () => {
    const { db, latest } = fakeDb([1, []]);

    await migrateLatest(db);

    const config = latest.mock.calls[0]?.[0];
    expect(config).not.toHaveProperty('directory');
    expect(config).not.toHaveProperty('loadExtensions');
    expect(config?.migrationSource).toBeInstanceOf(StaticMigrationSource);
  });

  it('fails if knex answers in a shape it does not know', async () => {
    await expect(migrateLatest(fakeDb({ done: true }).db)).rejects.toThrow();
  });
});

describe('rollbackLatestBatch', () => {
  it('rolls back the last batch and returns its names', async () => {
    const { db, rollback } = fakeDb([1, ['20261207_04_constants_snapshots']]);

    const run = await rollbackLatestBatch(db);

    expect(run).toEqual({ batch: 1, migrations: ['20261207_04_constants_snapshots'] });
    expect(rollback).toHaveBeenCalledTimes(1);
  });

  it('reports nothing rolled back', async () => {
    expect(await rollbackLatestBatch(fakeDb([0, []]).db)).toEqual({ batch: 0, migrations: [] });
  });
});
