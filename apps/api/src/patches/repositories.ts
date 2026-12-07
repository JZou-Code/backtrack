import type { ConstantsResource } from '../opendota/index.ts';
import type { EntityType, PatchNoteRow, PatchRelease } from '../valve/index.ts';

export const PATCH_NOTES_STATUSES = ['loaded', 'not_found'] as const;
// loaded: the notes are in patch_notes. not_found: Valve had no notes for the patch.
export type PatchNotesStatus = (typeof PATCH_NOTES_STATUSES)[number];

// One row of the patches table.
export interface PatchRecord {
  patchNumber: string;
  releasedAt: Date;
  notesBlobKey: string | null;
  notesFetchedAt: Date | null;
  // null until the notes have been asked for.
  notesStatus: PatchNotesStatus | null;
  // Set once a snapshot of every constants resource is stored.
  constantsCapturedAt: Date | null;
}

// not_found keeps the blob key when Valve answered with a document that holds no notes.
export type NotesOutcome =
  | { status: 'loaded'; blobKey: string; rows: readonly PatchNoteRow[] }
  | { status: 'not_found'; blobKey: string | null };

export interface NoteEntity {
  entityType: EntityType;
  entityId: number;
}

// A stored note with its row id.
export interface StoredPatchNote extends PatchNoteRow {
  id: number;
}

// Hero notes of these heroes, and item and neutral item notes of these items.
export interface NoteFilter {
  heroIds: readonly number[];
  itemIds: readonly number[];
}

// One row of the constants_snapshots table.
export interface ConstantsSnapshot {
  patchNumber: string;
  resource: ConstantsResource;
  blobKey: string;
  capturedAt: Date;
  // Set when the file was read from the dotaconstants repository at this commit; absent when it
  // came from OpenDota's API while the patch was current.
  commit?: { sha: string; committedAt: Date };
}

export interface PatchReleaseLookup {
  list(): Promise<PatchRelease[]>;
}

// The patches table and the patch_notes rows that belong to each patch.
export interface PatchRepository extends PatchReleaseLookup {
  // Ordered by release time.
  listAll(): Promise<PatchRecord[]>;
  get(patchNumber: string): Promise<PatchRecord | null>;
  // Inserts the patches it does not have yet and returns their numbers. Leaves the others alone.
  insertMissing(releases: readonly PatchRelease[]): Promise<string[]>;
  // Replaces the notes of one patch and marks them fetched, in one transaction.
  recordNotes(patchNumber: string, outcome: NotesOutcome, now: Date): Promise<void>;
  // In the order of the patch notes document.
  listNotes(patchNumber: string, entity?: NoteEntity): Promise<PatchNoteRow[]>;
  // The notes of these patches with their ids, each patch in the order of its document.
  listStoredNotes(patchNumbers: readonly string[], filter?: NoteFilter): Promise<StoredPatchNote[]>;
  // How many notes each patch has. A patch with none is missing from the map.
  countNotes(): Promise<Map<string, number>>;
  markConstantsCaptured(patchNumber: string, at: Date): Promise<void>;
  // Marks every patch's notes as not fetched, so the next sync records them again from the
  // stored blobs. The rows stay until each patch is recorded again. Returns how many changed.
  forgetNotes(): Promise<number>;
}

export interface ConstantsSnapshotRepository {
  // Inserts the snapshot or replaces the one for the same patch and resource.
  save(snapshot: ConstantsSnapshot): Promise<void>;
  // Ordered by resource name.
  list(patchNumber: string): Promise<ConstantsSnapshot[]>;
}

export class UnknownPatchError extends Error {
  override name = 'UnknownPatchError';
}

export function checkNoteRows(patchNumber: string, outcome: NotesOutcome): void {
  if (outcome.status === 'loaded' && outcome.rows.some((row) => row.patchNumber !== patchNumber)) {
    throw new Error(`every note row must belong to patch ${patchNumber}`);
  }
}
