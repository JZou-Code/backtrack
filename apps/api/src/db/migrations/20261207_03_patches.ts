import type { Knex } from 'knex';

export const PATCH_NOTE_ENTITY_TYPES = [
  'general',
  'hero',
  'item',
  'neutral_item',
  'neutral_creep',
] as const;

export const PATCH_NOTE_KINDS = ['hero', 'ability', 'talent', 'item', 'general', 'creep'] as const;

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('patches', (table) => {
    table.text('patch_number').primary();
    table.timestamp('released_at', { useTz: true }).notNullable();
    table.text('notes_blob_key').nullable();
    table.timestamp('notes_fetched_at', { useTz: true }).nullable();
    table.timestamp('constants_captured_at', { useTz: true }).nullable();
  });

  await knex.schema.createTable('patch_notes', (table) => {
    table.bigIncrements('id');
    table.text('patch_number').notNullable().references('patch_number').inTable('patches');
    table
      .text('entity_type')
      .notNullable()
      .checkIn([...PATCH_NOTE_ENTITY_TYPES], 'patch_notes_entity_type_check');
    table.integer('entity_id').nullable();
    // A general section's title or a neutral creep's name, which have no id.
    table.text('entity_name').nullable();
    table.integer('ability_id').nullable();
    table
      .text('kind')
      .notNullable()
      .checkIn([...PATCH_NOTE_KINDS], 'patch_notes_kind_check');
    table.integer('ordinal').notNullable();
    table.integer('indent_level').notNullable();
    table.text('note').notNullable();
    table.text('info').nullable();
    table.index(['entity_type', 'entity_id', 'patch_number'], 'patch_notes_entity_index');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('patch_notes');
  await knex.schema.dropTable('patches');
}
