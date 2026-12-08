// Patch notes as the API serves them. Valve's patch notes are flattened into one row per note.

export type PatchNoteEntityType = 'general' | 'hero' | 'item' | 'neutral_item' | 'neutral_creep';

export type PatchNoteKind = 'hero' | 'ability' | 'talent' | 'item' | 'general' | 'creep';

// loaded: the notes are stored. not_found: Valve's data feed has no notes for the patch (7.23
// and 7.28 were published as separate pages). null: the notes have not been fetched yet.
export type PatchNotesStatus = 'loaded' | 'not_found' | null;

export interface PatchNoteView {
  // The patch_notes row id. Stable until the patch's notes are recorded again; cite it.
  id: number;
  patchNumber: string;
  entityType: PatchNoteEntityType;
  // The hero id for a hero, the item id for an item or neutral item, null otherwise.
  entityId: number | null;
  // The hero or item name from the constants, a general section's title, or a neutral creep's
  // name. null when none is known.
  entityName: string | null;
  // The item key from the constants, such as blink, for item images. null otherwise.
  entityKey: string | null;
  kind: PatchNoteKind;
  // Valve's ability id on an ability note.
  abilityId: number | null;
  // From the ability_ids and abilities of the constants snapshot; null when they do not name it.
  abilityName: string | null;
  // The hero subsection, such as a facet name or Innate Ability.
  section: string | null;
  // Valve's facet key when the subsection is a facet.
  facet: string | null;
  // 1 is a top-level note; higher levels sit under the note before them.
  indentLevel: number;
  note: string;
  info: string | null;
}

export interface PatchSummary {
  patchNumber: string;
  // The base patch of the patch's version: 7.41 for 7.41, 7.41a and 7.41d.
  version: string;
  releasedAt: string;
  notesStatus: PatchNotesStatus;
  noteCount: number;
}

// The patches in force for a match, and the notes among them about the match's heroes and items.
export interface PatchChanges {
  // The match's own patch. null when the match is older than the first patch with notes.
  patchNumber: string | null;
  version: string | null;
  // Why there are no patches, when there are none.
  reason: string | null;
  heroIds: number[];
  itemIds: number[];
  // The match's patch back to and including the base patch of its version, newest first.
  // noteCount counts the notes listed here, not all of the patch's notes.
  patches: (PatchSummary & { notes: PatchNoteView[] })[];
}

export interface PatchList {
  // Newest first.
  patches: PatchSummary[];
}

export interface PatchPage {
  patch: PatchSummary;
  // In the order of Valve's document: general, heroes, items, neutral items, neutral creeps.
  notes: PatchNoteView[];
  // Image URLs on Valve's Steam CDN. Heroes by hero id, items by item key.
  images: {
    heroes: Record<string, { portrait: string; icon: string }>;
    items: Record<string, string>;
  };
}
