import type { Knex } from 'knex';

// Citation ids a model answer named that the run never showed, dropped before the citation check;
// and the model turns of the run with the usage of each, to see what the cache served.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('model_runs', (table) => {
    table.jsonb('dropped_ids').notNullable().defaultTo('[]');
    table.integer('turns').notNullable().defaultTo(0);
    table.jsonb('turn_usage').notNullable().defaultTo('[]');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('model_runs', (table) => {
    table.dropColumn('turn_usage');
    table.dropColumn('turns');
    table.dropColumn('dropped_ids');
  });
}
