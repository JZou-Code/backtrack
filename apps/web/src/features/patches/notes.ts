import type {
  PatchChanges,
  PatchNoteEntityType,
  PatchNoteView,
  PatchSummary,
} from '@dota-postgame/shared';

export interface EntityGroup {
  key: string;
  entityType: PatchNoteEntityType;
  entityId: number | null;
  entityName: string | null;
  entityKey: string | null;
  notes: PatchNoteView[];
}

// Consecutive notes about the same hero, item, general section or creep, in document order.
export function groupByEntity(notes: readonly PatchNoteView[]): EntityGroup[] {
  const groups: EntityGroup[] = [];
  for (const note of notes) {
    const key = `${note.entityType}:${note.entityId ?? note.entityName ?? ''}`;
    const last = groups.at(-1);
    if (last?.key === key) last.notes.push(note);
    else {
      groups.push({
        key,
        entityType: note.entityType,
        entityId: note.entityId,
        entityName: note.entityName,
        entityKey: note.entityKey,
        notes: [note],
      });
    }
  }
  return groups;
}

// What a run of a hero's notes is about: its base stats (null), a facet or other subsection, an
// ability, or its talents. Abilities have no names: the stored constants do not map Valve's ids.
export function blockLabel(note: PatchNoteView): string | null {
  if (note.section !== null) return note.facet === null ? note.section : `Facet: ${note.section}`;
  if (note.kind === 'talent') return 'Talents';
  if (note.kind === 'ability') return note.abilityName ?? 'Ability';
  return null;
}

export interface NoteBlock {
  key: string;
  label: string | null;
  notes: PatchNoteView[];
}

// Consecutive notes with the same label; each ability is its own block.
export function noteBlocks(notes: readonly PatchNoteView[]): NoteBlock[] {
  const blocks: (NoteBlock & { run: string })[] = [];
  for (const note of notes) {
    const label = blockLabel(note);
    const run = `${label ?? ''}|${note.kind === 'ability' ? String(note.abilityId) : ''}`;
    const last = blocks.at(-1);
    if (last?.run === run) last.notes.push(note);
    else blocks.push({ key: String(note.id), run, label, notes: [note] });
  }
  return blocks.map(({ run: _run, ...block }) => block);
}

// "7.41 to 7.41d" for the patches in force, or just "7.41" when the match is on a base patch.
export function patchRange(changes: Pick<PatchChanges, 'patches'>): string {
  const newest = changes.patches[0]?.patchNumber;
  const oldest = changes.patches.at(-1)?.patchNumber;
  if (newest === undefined || oldest === undefined) return '';
  return newest === oldest ? newest : `${oldest} to ${newest}`;
}

export interface VersionGroup {
  version: string;
  patches: PatchSummary[];
}

// Patches grouped by version, keeping the order they come in.
export function versionGroups(patches: readonly PatchSummary[]): VersionGroup[] {
  const groups: VersionGroup[] = [];
  for (const patch of patches) {
    const last = groups.at(-1);
    if (last?.version === patch.version) last.patches.push(patch);
    else groups.push({ version: patch.version, patches: [patch] });
  }
  return groups;
}

export const ENTITY_SECTIONS: readonly { type: PatchNoteEntityType; title: string }[] = [
  { type: 'general', title: 'General' },
  { type: 'hero', title: 'Heroes' },
  { type: 'item', title: 'Items' },
  { type: 'neutral_item', title: 'Neutral items' },
  { type: 'neutral_creep', title: 'Neutral creeps' },
];

// Why a patch has no notes here.
export function noNotesReason(patch: Pick<PatchSummary, 'patchNumber' | 'notesStatus'>): string {
  return patch.notesStatus === 'not_found'
    ? `Valve published ${patch.patchNumber} as a separate page on the Dota 2 site, not in the data feed this site reads, so its notes are not here.`
    : `The notes of ${patch.patchNumber} have not been loaded yet.`;
}
