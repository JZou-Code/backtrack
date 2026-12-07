import type { Knex } from 'knex';

export const PATCH_NOTES_STATUSES = ['loaded', 'not_found'] as const;

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('patches', (table) => {
    table
      .text('notes_status')
      .nullable()
      .checkIn([...PATCH_NOTES_STATUSES], 'patches_notes_status_check');
    table.check(
      '(notes_status is null) = (notes_fetched_at is null)',
      {},
      'patches_notes_fetched_check',
    );
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('patches', (table) => {
    table.dropChecks(['patches_notes_fetched_check']);
    table.dropColumn('notes_status');
  });
}
