import type { Knex } from 'knex';

// Frozen with the migration.
const KINDS = ['review', 'question'];
const OUTCOMES = ['answered', 'incomplete', 'failed'];

// Every model run, and the answers kept so the same review or question costs nothing twice.
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('model_runs', (table) => {
    table.bigIncrements('id');
    table
      .bigInteger('match_id')
      .notNullable()
      .references('match_id')
      .inTable('matches')
      .onDelete('CASCADE');
    table.integer('player_slot').nullable();
    table.text('kind').notNullable().checkIn(KINDS, 'model_runs_kind_check');
    // The prompt version and the model, such as review-p1+claude-opus-5-5.
    table.text('generator').notNullable();
    table.text('question').nullable();
    // Each call: the tool, its input, whether it ran, and the size of its result.
    table.jsonb('tool_calls').notNullable();
    table.integer('input_tokens').notNullable();
    table.integer('output_tokens').notNullable();
    table.integer('cache_read_tokens').notNullable();
    table.integer('cache_write_tokens').notNullable();
    table.decimal('cost_usd', 12, 6).nullable();
    table.text('outcome').notNullable().checkIn(OUTCOMES, 'model_runs_outcome_check');
    table.text('reason').nullable();
    // The references the citation check dropped, with why.
    table.jsonb('dropped').notNullable();
    // The final structured answer only; no other model text is kept.
    table.jsonb('answer').nullable();
    table.integer('duration_ms').notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable();
    table.index(['match_id', 'created_at']);
  });
  await knex.schema.createTable('model_answers', (table) => {
    table
      .bigInteger('match_id')
      .notNullable()
      .references('match_id')
      .inTable('matches')
      .onDelete('CASCADE');
    // -1 when no player was chosen, so the key has no null in it.
    table.integer('player_slot').notNullable();
    table.integer('metrics_version').notNullable();
    table.text('generator').notNullable();
    // The normalised question; empty for a review.
    table.text('question_key').notNullable();
    table.text('kind').notNullable().checkIn(KINDS, 'model_answers_kind_check');
    table.jsonb('answer').notNullable();
    table
      .bigInteger('run_id')
      .nullable()
      .references('id')
      .inTable('model_runs')
      .onDelete('SET NULL');
    table.timestamp('created_at', { useTz: true }).notNullable();
    table.primary(['match_id', 'player_slot', 'metrics_version', 'generator', 'question_key']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('model_answers');
  await knex.schema.dropTable('model_runs');
}
