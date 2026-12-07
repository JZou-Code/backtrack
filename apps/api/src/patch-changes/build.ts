import type { PatchChanges, PatchNoteView, PatchPage, PatchSummary } from '@dota-postgame/shared';
import { cdnUrl, heroName, type GameConstants } from '../metrics/index.ts';
import type { PatchRecord, StoredPatchNote } from '../patches/index.ts';
import { patchVersion } from './versions.ts';

export function toNoteView(row: StoredPatchNote, constants: GameConstants): PatchNoteView {
  let entityName = row.entityName;
  let entityKey: string | null = null;
  if (row.entityId !== null && row.entityType === 'hero') {
    entityName = constants.heroesById.has(row.entityId) ? heroName(constants, row.entityId) : null;
  }
  if (row.entityId !== null && (row.entityType === 'item' || row.entityType === 'neutral_item')) {
    const item = constants.itemsById.get(row.entityId);
    entityName = item?.name ?? null;
    entityKey = item?.key ?? null;
  }
  return {
    id: row.id,
    patchNumber: row.patchNumber,
    entityType: row.entityType,
    entityId: row.entityId,
    entityName,
    entityKey,
    kind: row.kind,
    abilityId: row.abilityId,
    abilityName:
      row.abilityId === null ? null : (constants.abilityNames.get(row.abilityId) ?? null),
    section: row.section,
    facet: row.facet,
    indentLevel: row.indentLevel,
    note: row.note,
    info: row.info,
  };
}

export function toSummary(record: PatchRecord, noteCount: number): PatchSummary {
  return {
    patchNumber: record.patchNumber,
    version: patchVersion(record.patchNumber) ?? record.patchNumber,
    releasedAt: record.releasedAt.toISOString(),
    notesStatus: record.notesStatus,
    noteCount,
  };
}

export interface PatchChangesInput {
  // The match's patch. null when it is older than every stored patch.
  patchNumber: string | null;
  heroIds: readonly number[];
  itemIds: readonly number[];
}

function unique(ids: readonly number[]): number[] {
  return [...new Set(ids)].sort((a, b) => a - b);
}

// inForce: the patches in force, newest first. notes: their stored notes about the asked heroes
// and items, in document order.
export function buildPatchChanges(
  input: PatchChangesInput,
  inForce: readonly PatchRecord[],
  notes: readonly StoredPatchNote[],
  constants: GameConstants,
  oldestPatch: string | null,
): PatchChanges {
  const base = {
    patchNumber: input.patchNumber,
    version: input.patchNumber === null ? null : patchVersion(input.patchNumber),
    heroIds: unique(input.heroIds),
    itemIds: unique(input.itemIds),
  };
  if (input.patchNumber === null) {
    return {
      ...base,
      reason:
        oldestPatch === null
          ? 'no patches are stored'
          : `the match was played before ${oldestPatch}, the oldest patch with notes`,
      patches: [],
    };
  }
  if (inForce.length === 0) {
    return { ...base, reason: `patch ${input.patchNumber} is not in the patch list`, patches: [] };
  }
  return {
    ...base,
    reason: null,
    patches: inForce.map((record) => {
      const own = notes
        .filter((note) => note.patchNumber === record.patchNumber)
        .map((note) => toNoteView(note, constants));
      return { ...toSummary(record, own.length), notes: own };
    }),
  };
}

// Every patch, newest first, with how many notes it has.
export function buildPatchList(
  records: readonly PatchRecord[],
  counts: ReadonlyMap<string, number>,
): PatchSummary[] {
  return [...records]
    .sort((a, b) => b.releasedAt.getTime() - a.releasedAt.getTime())
    .map((record) => toSummary(record, counts.get(record.patchNumber) ?? 0));
}

// One patch with all its notes, and images of the heroes and items they name.
export function buildPatchPage(
  record: PatchRecord,
  notes: readonly StoredPatchNote[],
  constants: GameConstants,
): PatchPage {
  const views = notes.map((note) => toNoteView(note, constants));
  const heroes: PatchPage['images']['heroes'] = {};
  const items: PatchPage['images']['items'] = {};
  for (const view of views) {
    if (view.entityType === 'hero' && view.entityId !== null) {
      const hero = constants.heroesById.get(view.entityId);
      const portrait = cdnUrl(hero?.img ?? null);
      const icon = cdnUrl(hero?.icon ?? null);
      if (portrait !== null && icon !== null) heroes[String(view.entityId)] = { portrait, icon };
    }
    if (view.entityKey !== null) {
      const url = cdnUrl(constants.itemsByKey.get(view.entityKey)?.img ?? null);
      if (url !== null) items[view.entityKey] = url;
    }
  }
  return { patch: toSummary(record, views.length), notes: views, images: { heroes, items } };
}
