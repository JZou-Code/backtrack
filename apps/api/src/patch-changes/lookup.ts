import type { PatchChanges, PatchList, PatchPage } from '@dota-postgame/shared';
import type { GameConstants } from '../metrics/index.ts';
import type { PatchRepository } from '../patches/index.ts';
import {
  buildPatchChanges,
  buildPatchList,
  buildPatchPage,
  type PatchChangesInput,
} from './build.ts';
import { patchesInForce } from './versions.ts';

export type PatchReader = Pick<
  PatchRepository,
  'listAll' | 'get' | 'listStoredNotes' | 'countNotes'
>;

// The patch notes in force for a match that concern its heroes and items. This is the retrieval
// step of the review: the output shape is meant to stay.
export async function lookupPatchChanges(
  input: PatchChangesInput,
  patches: PatchReader,
  constants: GameConstants,
): Promise<PatchChanges> {
  const all = await patches.listAll();
  const inForce = input.patchNumber === null ? [] : patchesInForce(input.patchNumber, all);
  const notes =
    inForce.length === 0
      ? []
      : await patches.listStoredNotes(
          inForce.map((patch) => patch.patchNumber),
          { heroIds: input.heroIds, itemIds: input.itemIds },
        );
  return buildPatchChanges(input, inForce, notes, constants, all[0]?.patchNumber ?? null);
}

export async function listPatches(patches: PatchReader): Promise<PatchList> {
  const [records, counts] = await Promise.all([patches.listAll(), patches.countNotes()]);
  return { patches: buildPatchList(records, counts) };
}

// null when there is no such patch.
export async function readPatchPage(
  patchNumber: string,
  patches: PatchReader,
  constants: GameConstants,
): Promise<PatchPage | null> {
  const record = await patches.get(patchNumber);
  if (record === null) return null;
  return buildPatchPage(record, await patches.listStoredNotes([patchNumber]), constants);
}
