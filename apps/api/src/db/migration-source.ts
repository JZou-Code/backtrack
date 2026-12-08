import type { Knex } from 'knex';
import * as matches from './migrations/20261207_01_matches.ts';
import * as matchJobs from './migrations/20261207_02_match_jobs.ts';
import * as patches from './migrations/20261207_03_patches.ts';
import * as constantsSnapshots from './migrations/20261207_04_constants_snapshots.ts';
import * as matchJobsSchedule from './migrations/20261207_05_match_jobs_schedule.ts';
import * as patchesNotesStatus from './migrations/20261207_06_patches_notes_status.ts';
import * as patchNotesSections from './migrations/20261207_07_patch_notes_sections.ts';
import * as matchMetrics from './migrations/20261207_08_match_metrics.ts';
import * as constantsHistory from './migrations/20261208_09_constants_history.ts';
import * as modelRuns from './migrations/20261208_10_model_runs.ts';
import * as modelRunsDroppedIds from './migrations/20261208_11_model_runs_dropped_ids.ts';

export interface MigrationModule {
  up: (knex: Knex) => Promise<void>;
  down: (knex: Knex) => Promise<void>;
}

export interface NamedMigration {
  name: string;
  module: MigrationModule;
}

// Imported by name, not read from a folder, so a bundler sees every migration.
// A new migration goes at the end. A name never changes once it has run anywhere.
export const MIGRATIONS: readonly NamedMigration[] = [
  { name: '20261207_01_matches', module: matches },
  { name: '20261207_02_match_jobs', module: matchJobs },
  { name: '20261207_03_patches', module: patches },
  { name: '20261207_04_constants_snapshots', module: constantsSnapshots },
  { name: '20261207_05_match_jobs_schedule', module: matchJobsSchedule },
  { name: '20261207_06_patches_notes_status', module: patchesNotesStatus },
  { name: '20261207_07_patch_notes_sections', module: patchNotesSections },
  { name: '20261207_08_match_metrics', module: matchMetrics },
  { name: '20261208_09_constants_history', module: constantsHistory },
  { name: '20261208_10_model_runs', module: modelRuns },
  { name: '20261208_11_model_runs_dropped_ids', module: modelRunsDroppedIds },
];

export class StaticMigrationSource implements Knex.MigrationSource<NamedMigration> {
  readonly #migrations: readonly NamedMigration[];

  constructor(migrations: readonly NamedMigration[] = MIGRATIONS) {
    this.#migrations = migrations;
  }

  getMigrations(): Promise<NamedMigration[]> {
    return Promise.resolve([...this.#migrations]);
  }

  getMigrationName(migration: NamedMigration): string {
    return migration.name;
  }

  getMigration(migration: NamedMigration): Promise<Knex.Migration> {
    return Promise.resolve(migration.module);
  }
}
