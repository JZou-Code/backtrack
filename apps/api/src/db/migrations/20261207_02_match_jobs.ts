import type { Knex } from 'knex';

export const MATCH_JOB_STATUSES = [
  'queued',
  'parse_requested',
  'done',
  'done_unparsed',
  'failed',
] as const;

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('match_jobs', (table) => {
    table.bigInteger('match_id').primary();
    table
      .text('status')
      .notNullable()
      .checkIn([...MATCH_JOB_STATUSES], 'match_jobs_status_check');
    table.bigInteger('parse_job_id').nullable();
    table.integer('attempts').notNullable().defaultTo(0);
    table.text('last_error').nullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('match_jobs');
}
