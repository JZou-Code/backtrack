import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('patch_notes', (table) => {
    table.text('section').nullable();
    table.text('facet').nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('patch_notes', (table) => {
    table.dropColumn('facet');
    table.dropColumn('section');
  });
}
