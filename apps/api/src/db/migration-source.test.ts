import { describe, expect, it } from 'vitest';
import { MATCH_JOB_STATUSES } from '../matches/index.ts';
import { CONSTANTS_RESOURCES } from '../opendota/index.ts';
import { PATCH_NOTES_STATUSES } from '../patches/index.ts';
import { ENTITY_TYPES, NOTE_KINDS } from '../valve/index.ts';
import { MIGRATIONS, StaticMigrationSource } from './migration-source.ts';
import { MATCH_JOB_STATUSES as MIGRATION_JOB_STATUSES } from './migrations/20261207_02_match_jobs.ts';
import { CONSTANTS_SNAPSHOT_RESOURCES } from './migrations/20261208_09_constants_history.ts';
import { PATCH_NOTE_ENTITY_TYPES, PATCH_NOTE_KINDS } from './migrations/20261207_03_patches.ts';
import { PATCH_NOTES_STATUSES as MIGRATION_NOTES_STATUSES } from './migrations/20261207_06_patches_notes_status.ts';

const names = MIGRATIONS.map((migration) => migration.name);

describe('MIGRATIONS', () => {
  it('has unique names', () => {
    expect(new Set(names).size).toBe(names.length);
  });

  it('is in name order, so the order is the same however they are listed', () => {
    expect([...names].sort()).toEqual(names);
  });

  it('names each one with a date and a number', () => {
    for (const name of names) expect(name).toMatch(/^\d{8}_\d{2}_[a-z_]+$/);
  });

  it('gives every migration an up and a down', () => {
    for (const { module } of MIGRATIONS) {
      expect(module.up).toBeTypeOf('function');
      expect(module.down).toBeTypeOf('function');
    }
  });
});

describe('StaticMigrationSource', () => {
  it('lists the migrations in order', async () => {
    const source = new StaticMigrationSource();

    const listed = await source.getMigrations();

    expect(listed.map((migration) => source.getMigrationName(migration))).toEqual(names);
  });

  it('hands back the module of a migration', async () => {
    const source = new StaticMigrationSource();
    const [first] = MIGRATIONS;
    if (first === undefined) throw new Error('no migrations');

    expect(await source.getMigration(first)).toBe(first.module);
  });

  it('returns a copy of its list', async () => {
    const source = new StaticMigrationSource();

    (await source.getMigrations()).pop();

    expect(await source.getMigrations()).toHaveLength(MIGRATIONS.length);
  });

  it('can be given another list', async () => {
    const one = MIGRATIONS.slice(0, 1);

    expect(await new StaticMigrationSource(one).getMigrations()).toEqual(one);
  });
});

describe('the CHECK lists in the migrations', () => {
  it('match the patch note types that flattenPatchNotes writes', () => {
    expect([...PATCH_NOTE_ENTITY_TYPES].sort()).toEqual([...ENTITY_TYPES].sort());
    expect([...PATCH_NOTE_KINDS].sort()).toEqual([...NOTE_KINDS].sort());
  });

  it('match the job statuses the match handler uses', () => {
    expect([...MIGRATION_JOB_STATUSES].sort()).toEqual([...MATCH_JOB_STATUSES].sort());
  });

  it('match the notes statuses the patch repositories write', () => {
    expect([...MIGRATION_NOTES_STATUSES].sort()).toEqual([...PATCH_NOTES_STATUSES].sort());
  });

  it('match the constants the OpenDota client fetches', () => {
    expect([...CONSTANTS_SNAPSHOT_RESOURCES].sort()).toEqual([...CONSTANTS_RESOURCES].sort());
  });
});
