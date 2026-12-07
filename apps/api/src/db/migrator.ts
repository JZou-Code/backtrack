import type { Knex } from 'knex';
import { z } from 'zod';
import { StaticMigrationSource } from './migration-source.ts';

export interface MigrationRun {
  batch: number;
  // Names in the order they ran.
  migrations: string[];
}

// knex types these results as any. This is the shape it returns: [batch number, names].
const runSchema = z.tuple([z.number().int(), z.array(z.string())]);

function migratorConfig(source: StaticMigrationSource): Knex.MigratorConfig {
  return { migrationSource: source, tableName: 'knex_migrations' };
}

export async function migrateLatest(
  db: Knex,
  source = new StaticMigrationSource(),
): Promise<MigrationRun> {
  const [batch, migrations] = runSchema.parse(await db.migrate.latest(migratorConfig(source)));
  return { batch, migrations };
}

export async function rollbackLatestBatch(
  db: Knex,
  source = new StaticMigrationSource(),
): Promise<MigrationRun> {
  const [batch, migrations] = runSchema.parse(await db.migrate.rollback(migratorConfig(source)));
  return { batch, migrations };
}
