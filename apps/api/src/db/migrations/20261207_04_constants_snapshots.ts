import type { Knex } from 'knex';

export const CONSTANTS_SNAPSHOT_RESOURCES = [
  'heroes',
  'items',
  'abilities',
  'hero_abilities',
] as const;

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('constants_snapshots', (table) => {
    table.text('patch_number').notNullable().references('patch_number').inTable('patches');
    table
      .text('resource')
      .notNullable()
      .checkIn([...CONSTANTS_SNAPSHOT_RESOURCES], 'constants_snapshots_resource_check');
    table.primary(['patch_number', 'resource']);
    table.text('blob_key').notNullable();
    table.timestamp('captured_at', { useTz: true }).notNullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('constants_snapshots');
}
