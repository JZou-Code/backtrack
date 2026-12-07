import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('match_metrics', (table) => {
    table
      .bigInteger('match_id')
      .primary()
      .references('match_id')
      .inTable('matches')
      .onDelete('CASCADE');
    table.integer('metrics_version').notNullable();
    table.text('constants_patch').nullable();
    table.timestamp('computed_at', { useTz: true }).notNullable();
    table.jsonb('metrics').notNullable();
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('match_metrics');
}
