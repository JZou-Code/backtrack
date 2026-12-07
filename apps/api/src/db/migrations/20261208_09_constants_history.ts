import type { Knex } from 'knex';

// Frozen with the migration: the resources before and after it.
const RESOURCES_BEFORE = ['heroes', 'items', 'abilities', 'hero_abilities'];
export const CONSTANTS_SNAPSHOT_RESOURCES = [...RESOURCES_BEFORE, 'ability_ids'];

// A snapshot can now come from the dotaconstants repository at a commit, besides OpenDota's API
// while the patch was current. A commit snapshot keeps the commit it was read at.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('constants_snapshots', (table) => {
    table.dropChecks(['constants_snapshots_resource_check']);
    table.text('commit_sha').nullable();
    table.timestamp('committed_at', { useTz: true }).nullable();
  });
  await knex.schema.alterTable('constants_snapshots', (table) => {
    table.check(
      `resource in (${CONSTANTS_SNAPSHOT_RESOURCES.map((r) => `'${r}'`).join(', ')})`,
      {},
      'constants_snapshots_resource_check',
    );
    table.check(
      '(commit_sha is null) = (committed_at is null)',
      {},
      'constants_snapshots_commit_check',
    );
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex('constants_snapshots').where('resource', 'ability_ids').delete();
  await knex.schema.alterTable('constants_snapshots', (table) => {
    table.dropChecks(['constants_snapshots_commit_check', 'constants_snapshots_resource_check']);
    table.dropColumn('committed_at');
    table.dropColumn('commit_sha');
  });
  await knex.schema.alterTable('constants_snapshots', (table) => {
    table.check(
      `resource in (${RESOURCES_BEFORE.map((r) => `'${r}'`).join(', ')})`,
      {},
      'constants_snapshots_resource_check',
    );
  });
}
