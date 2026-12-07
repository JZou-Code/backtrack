import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('matches', (table) => {
    table.bigInteger('match_id').primary();
    table.timestamp('start_time', { useTz: true }).notNullable();
    table.integer('duration_seconds').notNullable();
    table.boolean('radiant_win').notNullable();
    table.integer('game_mode').notNullable();
    table.integer('lobby_type').notNullable();
    table.integer('opendota_patch_id').nullable();
    table.text('patch_number').nullable();
    table.boolean('is_parsed').notNullable();
    table.text('raw_blob_key').notNullable();
    table.timestamp('fetched_at', { useTz: true }).notNullable();
  });

  await knex.schema.createTable('match_players', (table) => {
    table
      .bigInteger('match_id')
      .notNullable()
      .references('match_id')
      .inTable('matches')
      .onDelete('CASCADE');
    table.integer('player_slot').notNullable();
    table.primary(['match_id', 'player_slot']);
    table.bigInteger('account_id').nullable();
    table.integer('hero_id').notNullable();
    table.boolean('is_radiant').notNullable();
    for (const column of [
      'kills',
      'deaths',
      'assists',
      'last_hits',
      'denies',
      'gold_per_min',
      'xp_per_min',
      'net_worth',
      'level',
    ]) {
      table.integer(column).notNullable();
    }
    table.integer('lane_role').nullable();
    table.integer('rank_tier').nullable();
    // Parsed matches only. null when OpenDota has not parsed the replay.
    for (const column of [
      'gold_t',
      'xp_t',
      'lh_t',
      'dn_t',
      'purchase_log',
      'kills_log',
      'deaths_log',
    ]) {
      table.jsonb(column).nullable();
    }
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('match_players');
  await knex.schema.dropTable('matches');
}
