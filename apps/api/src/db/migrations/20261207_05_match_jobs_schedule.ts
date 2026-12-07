import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('match_jobs', (table) => {
    table.timestamp('next_check_at', { useTz: true }).nullable();
    table.timestamp('parse_finished_at', { useTz: true }).nullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('match_jobs', (table) => {
    table.dropColumn('parse_finished_at');
    table.dropColumn('next_check_at');
  });
}
