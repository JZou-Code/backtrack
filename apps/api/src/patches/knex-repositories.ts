import type { Knex } from 'knex';
import { z } from 'zod';
import { CONSTANTS_RESOURCES } from '../opendota/index.ts';
import { ENTITY_TYPES, NOTE_KINDS, type PatchNoteRow, type PatchRelease } from '../valve/index.ts';
import {
  checkNoteRows,
  PATCH_NOTES_STATUSES,
  UnknownPatchError,
  type ConstantsSnapshot,
  type ConstantsSnapshotRepository,
  type NoteEntity,
  type NoteFilter,
  type NotesOutcome,
  type PatchRecord,
  type PatchRepository,
  type StoredPatchNote,
} from './repositories.ts';

const patchRecord = z
  .object({
    patch_number: z.string(),
    released_at: z.date(),
    notes_blob_key: z.string().nullable(),
    notes_fetched_at: z.date().nullable(),
    notes_status: z.enum(PATCH_NOTES_STATUSES).nullable(),
    constants_captured_at: z.date().nullable(),
  })
  .transform((row): PatchRecord => ({
    patchNumber: row.patch_number,
    releasedAt: row.released_at,
    notesBlobKey: row.notes_blob_key,
    notesFetchedAt: row.notes_fetched_at,
    notesStatus: row.notes_status,
    constantsCapturedAt: row.constants_captured_at,
  }));

const noteRecord = z
  .object({
    patch_number: z.string(),
    entity_type: z.enum(ENTITY_TYPES),
    entity_id: z.number().nullable(),
    entity_name: z.string().nullable(),
    ability_id: z.number().nullable(),
    kind: z.enum(NOTE_KINDS),
    ordinal: z.number(),
    indent_level: z.number(),
    note: z.string(),
    info: z.string().nullable(),
    section: z.string().nullable(),
    facet: z.string().nullable(),
  })
  .transform((row): PatchNoteRow => ({
    patchNumber: row.patch_number,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityName: row.entity_name,
    abilityId: row.ability_id,
    kind: row.kind,
    ordinal: row.ordinal,
    indentLevel: row.indent_level,
    note: row.note,
    info: row.info,
    section: row.section,
    facet: row.facet,
  }));

const snapshotRecord = z
  .object({
    patch_number: z.string(),
    resource: z.enum(CONSTANTS_RESOURCES),
    blob_key: z.string(),
    captured_at: z.date(),
    commit_sha: z.string().nullable(),
    committed_at: z.date().nullable(),
  })
  .transform((row): ConstantsSnapshot => ({
    patchNumber: row.patch_number,
    resource: row.resource,
    blobKey: row.blob_key,
    capturedAt: row.captured_at,
    ...(row.commit_sha !== null && row.committed_at !== null
      ? { commit: { sha: row.commit_sha, committedAt: row.committed_at } }
      : {}),
  }));

// bigint and count() come back as strings.
const bigintNumber = z.union([z.number(), z.string()]).transform(Number);

const storedNoteRecord = z
  .looseObject({ id: bigintNumber })
  .transform((row): StoredPatchNote => ({ ...noteRecord.parse(row), id: row.id }));

const countRecord = z.object({ patch_number: z.string(), count: bigintNumber });

const NOTE_COLUMNS = [
  'patch_number',
  'entity_type',
  'entity_id',
  'entity_name',
  'ability_id',
  'kind',
  'ordinal',
  'indent_level',
  'note',
  'info',
  'section',
  'facet',
];

// Keeps one insert well under the Postgres limit of 65535 bound values.
const INSERT_CHUNK = 1000;

function toNoteRecord(row: PatchNoteRow) {
  return {
    patch_number: row.patchNumber,
    entity_type: row.entityType,
    entity_id: row.entityId,
    entity_name: row.entityName,
    ability_id: row.abilityId,
    kind: row.kind,
    ordinal: row.ordinal,
    indent_level: row.indentLevel,
    note: row.note,
    info: row.info,
    section: row.section,
    facet: row.facet,
  };
}

function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === '23503';
}

export class KnexPatchRepository implements PatchRepository {
  readonly #db: Knex;

  constructor(db: Knex) {
    this.#db = db;
  }

  async list(): Promise<PatchRelease[]> {
    return (await this.listAll()).map((patch) => ({
      patchNumber: patch.patchNumber,
      releasedAt: patch.releasedAt,
    }));
  }

  async listAll(): Promise<PatchRecord[]> {
    const rows: unknown[] = await this.#db('patches')
      .orderBy('released_at')
      .orderByRaw('patch_number collate "C"');
    return rows.map((row) => patchRecord.parse(row));
  }

  async get(patchNumber: string): Promise<PatchRecord | null> {
    const row: unknown = await this.#db('patches').where('patch_number', patchNumber).first();
    return row === undefined ? null : patchRecord.parse(row);
  }

  async insertMissing(releases: readonly PatchRelease[]): Promise<string[]> {
    if (releases.length === 0) return [];
    const rows: unknown[] = await this.#db('patches')
      .insert(
        releases.map((release) => ({
          patch_number: release.patchNumber,
          released_at: release.releasedAt,
        })),
      )
      .onConflict('patch_number')
      .ignore()
      .returning('patch_number');
    return rows.map((row) => z.object({ patch_number: z.string() }).parse(row).patch_number);
  }

  async recordNotes(patchNumber: string, outcome: NotesOutcome, now: Date): Promise<void> {
    checkNoteRows(patchNumber, outcome);
    await this.#db.transaction(async (trx) => {
      const updated = await trx('patches').where('patch_number', patchNumber).update({
        notes_blob_key: outcome.blobKey,
        notes_fetched_at: now,
        notes_status: outcome.status,
      });
      if (updated === 0) throw new UnknownPatchError(`no patch ${patchNumber}`);
      await trx('patch_notes').where('patch_number', patchNumber).delete();
      if (outcome.status === 'loaded') {
        const records = outcome.rows.map(toNoteRecord);
        for (let start = 0; start < records.length; start += INSERT_CHUNK) {
          await trx('patch_notes').insert(records.slice(start, start + INSERT_CHUNK));
        }
      }
    });
  }

  async listNotes(patchNumber: string, entity?: NoteEntity): Promise<PatchNoteRow[]> {
    const query = this.#db('patch_notes').select(NOTE_COLUMNS).where('patch_number', patchNumber);
    if (entity !== undefined) {
      query.where({ entity_type: entity.entityType, entity_id: entity.entityId });
    }
    const rows: unknown[] = await query.orderBy('id');
    return rows.map((row) => noteRecord.parse(row));
  }

  async listStoredNotes(
    patchNumbers: readonly string[],
    filter?: NoteFilter,
  ): Promise<StoredPatchNote[]> {
    const query = this.#db('patch_notes')
      .select(['id', ...NOTE_COLUMNS])
      .whereIn('patch_number', [...patchNumbers]);
    if (filter !== undefined) {
      query.where((where) => {
        void where
          .where((hero) => {
            void hero.where('entity_type', 'hero').whereIn('entity_id', [...filter.heroIds]);
          })
          .orWhere((item) => {
            void item
              .whereIn('entity_type', ['item', 'neutral_item'])
              .whereIn('entity_id', [...filter.itemIds]);
          });
      });
    }
    const rows: unknown[] = await query.orderBy('id');
    return rows.map((row) => storedNoteRecord.parse(row));
  }

  async countNotes(): Promise<Map<string, number>> {
    const rows: unknown[] = await this.#db('patch_notes')
      .select('patch_number')
      .count({ count: '*' })
      .groupBy('patch_number');
    return new Map(
      rows.map((row) => {
        const { patch_number: patchNumber, count } = countRecord.parse(row);
        return [patchNumber, count];
      }),
    );
  }

  async markConstantsCaptured(patchNumber: string, at: Date): Promise<void> {
    const updated = await this.#db('patches')
      .where('patch_number', patchNumber)
      .update({ constants_captured_at: at });
    if (updated === 0) throw new UnknownPatchError(`no patch ${patchNumber}`);
  }

  async forgetNotes(): Promise<number> {
    return this.#db('patches')
      .whereNotNull('notes_fetched_at')
      .update({ notes_blob_key: null, notes_fetched_at: null, notes_status: null });
  }
}

export class KnexConstantsSnapshotRepository implements ConstantsSnapshotRepository {
  readonly #db: Knex;

  constructor(db: Knex) {
    this.#db = db;
  }

  async save(snapshot: ConstantsSnapshot): Promise<void> {
    try {
      await this.#db('constants_snapshots')
        .insert({
          patch_number: snapshot.patchNumber,
          resource: snapshot.resource,
          blob_key: snapshot.blobKey,
          captured_at: snapshot.capturedAt,
          commit_sha: snapshot.commit?.sha ?? null,
          committed_at: snapshot.commit?.committedAt ?? null,
        })
        .onConflict(['patch_number', 'resource'])
        .merge();
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new UnknownPatchError(`no patch ${snapshot.patchNumber}`, { cause: error });
      }
      throw error;
    }
  }

  async list(patchNumber: string): Promise<ConstantsSnapshot[]> {
    const rows: unknown[] = await this.#db('constants_snapshots')
      .where('patch_number', patchNumber)
      .orderByRaw('resource collate "C"');
    return rows.map((row) => snapshotRecord.parse(row));
  }
}
