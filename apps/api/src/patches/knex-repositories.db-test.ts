import type { Knex } from 'knex';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../db/index.ts';
import { emptyTables, testDatabaseUrl } from '../test-db/index.ts';
import { fixturePatchNotes } from '../test-support/index.ts';
import { flattenPatchNotes } from '../valve/index.ts';
import { KnexConstantsSnapshotRepository, KnexPatchRepository } from './knex-repositories.ts';
import { patchRepositoryContract } from './repository-contract.ts';

let db: Knex;

beforeAll(() => {
  db = createDatabase({ databaseUrl: testDatabaseUrl(process.env), maxConnections: 2 });
});

afterAll(async () => {
  await db.destroy();
});

patchRepositoryContract('knex', async () => {
  await emptyTables(db);
  return {
    patches: new KnexPatchRepository(db),
    constants: new KnexConstantsSnapshotRepository(db),
  };
});

describe('knex patch repositories on Postgres', () => {
  const T0 = new Date('2026-12-07T10:00:00Z');

  beforeEach(async () => {
    await emptyTables(db);
    await new KnexPatchRepository(db).insertMissing([
      { patchNumber: '7.42', releasedAt: new Date(1794988800 * 1000) },
    ]);
  });

  it('keeps the old notes when the new rows fail, as one transaction', async () => {
    const repo = new KnexPatchRepository(db);
    const rows = flattenPatchNotes(fixturePatchNotes());
    await repo.recordNotes('7.42', { status: 'loaded', blobKey: 'a.json', rows }, T0);
    const broken = [{ ...rows[0], kind: 'spell' }] as unknown as typeof rows;

    await expect(
      repo.recordNotes('7.42', { status: 'loaded', blobKey: 'b.json', rows: broken }, T0),
    ).rejects.toThrow(/patch_notes_kind_check/);

    expect(await repo.listNotes('7.42')).toHaveLength(rows.length);
    expect((await repo.get('7.42'))?.notesBlobKey).toBe('a.json');
  });

  it('writes more rows than one insert chunk holds', async () => {
    const repo = new KnexPatchRepository(db);
    const [first] = flattenPatchNotes(fixturePatchNotes());
    if (first === undefined) throw new Error('no rows');
    const many = Array.from({ length: 2500 }, (_, index) => ({ ...first, ordinal: index + 1 }));

    await repo.recordNotes('7.42', { status: 'loaded', blobKey: 'a.json', rows: many }, T0);

    expect(await repo.listNotes('7.42')).toHaveLength(2500);
  });

  it('refuses a fetched time without a status at the database too', async () => {
    await expect(
      db('patches').where('patch_number', '7.42').update({ notes_fetched_at: T0 }),
    ).rejects.toThrow(/patches_notes_fetched_check/);
  });

  it('refuses an unknown notes status at the database too', async () => {
    await expect(
      db('patches')
        .where('patch_number', '7.42')
        .update({ notes_fetched_at: T0, notes_status: 'missing' }),
    ).rejects.toThrow(/patches_notes_status_check/);
  });
});
