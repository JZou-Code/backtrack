import type { PatchNoteRow, PatchRelease } from '../valve/index.ts';
import {
  checkNoteRows,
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

export function matchesFilter(row: PatchNoteRow, filter: NoteFilter): boolean {
  if (row.entityId === null) return false;
  if (row.entityType === 'hero') return filter.heroIds.includes(row.entityId);
  if (row.entityType === 'item' || row.entityType === 'neutral_item') {
    return filter.itemIds.includes(row.entityId);
  }
  return false;
}

// Plain code point order, as Postgres sorts with collate "C".
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function byRelease(a: PatchRecord, b: PatchRecord): number {
  return (
    a.releasedAt.getTime() - b.releasedAt.getTime() || compareText(a.patchNumber, b.patchNumber)
  );
}

export class InMemoryPatchRepository implements PatchRepository {
  readonly #patches = new Map<string, PatchRecord>();
  readonly #notes = new Map<string, StoredPatchNote[]>();
  #nextNoteId = 1;

  constructor(releases: readonly PatchRelease[] = []) {
    for (const release of releases) this.#insert(release);
  }

  list(): Promise<PatchRelease[]> {
    return Promise.resolve(
      [...this.#patches.values()].sort(byRelease).map((patch) => ({
        patchNumber: patch.patchNumber,
        releasedAt: new Date(patch.releasedAt),
      })),
    );
  }

  listAll(): Promise<PatchRecord[]> {
    return Promise.resolve(structuredClone([...this.#patches.values()].sort(byRelease)));
  }

  get(patchNumber: string): Promise<PatchRecord | null> {
    const patch = this.#patches.get(patchNumber);
    return Promise.resolve(patch === undefined ? null : structuredClone(patch));
  }

  insertMissing(releases: readonly PatchRelease[]): Promise<string[]> {
    const inserted: string[] = [];
    for (const release of releases) {
      if (this.#insert(release)) inserted.push(release.patchNumber);
    }
    return Promise.resolve(inserted);
  }

  recordNotes(patchNumber: string, outcome: NotesOutcome, now: Date): Promise<void> {
    return new Promise((resolve) => {
      const patch = this.#require(patchNumber);
      checkNoteRows(patchNumber, outcome);
      this.#notes.set(
        patchNumber,
        outcome.status === 'loaded'
          ? outcome.rows.map((row) => ({ ...structuredClone(row), id: this.#nextNoteId++ }))
          : [],
      );
      this.#patches.set(patchNumber, {
        ...patch,
        notesBlobKey: outcome.blobKey,
        notesFetchedAt: new Date(now),
        notesStatus: outcome.status,
      });
      resolve();
    });
  }

  listNotes(patchNumber: string, entity?: NoteEntity): Promise<PatchNoteRow[]> {
    const rows = (this.#notes.get(patchNumber) ?? []).filter(
      (row) =>
        entity === undefined ||
        (row.entityType === entity.entityType && row.entityId === entity.entityId),
    );
    return Promise.resolve(rows.map(({ id: _id, ...row }) => structuredClone(row)));
  }

  listStoredNotes(
    patchNumbers: readonly string[],
    filter?: NoteFilter,
  ): Promise<StoredPatchNote[]> {
    const rows = patchNumbers
      .flatMap((patchNumber) => this.#notes.get(patchNumber) ?? [])
      .filter((row) => filter === undefined || matchesFilter(row, filter))
      .sort((a, b) => a.id - b.id);
    return Promise.resolve(structuredClone(rows));
  }

  countNotes(): Promise<Map<string, number>> {
    return Promise.resolve(
      new Map(
        [...this.#notes].filter(([, rows]) => rows.length > 0).map(([p, rows]) => [p, rows.length]),
      ),
    );
  }

  markConstantsCaptured(patchNumber: string, at: Date): Promise<void> {
    return new Promise((resolve) => {
      const patch = this.#require(patchNumber);
      this.#patches.set(patchNumber, { ...patch, constantsCapturedAt: new Date(at) });
      resolve();
    });
  }

  forgetNotes(): Promise<number> {
    let changed = 0;
    for (const [patchNumber, patch] of this.#patches) {
      if (patch.notesFetchedAt === null) continue;
      this.#patches.set(patchNumber, {
        ...patch,
        notesBlobKey: null,
        notesFetchedAt: null,
        notesStatus: null,
      });
      changed += 1;
    }
    return Promise.resolve(changed);
  }

  #insert(release: PatchRelease): boolean {
    if (this.#patches.has(release.patchNumber)) return false;
    this.#patches.set(release.patchNumber, {
      patchNumber: release.patchNumber,
      releasedAt: new Date(release.releasedAt),
      notesBlobKey: null,
      notesFetchedAt: null,
      notesStatus: null,
      constantsCapturedAt: null,
    });
    return true;
  }

  #require(patchNumber: string): PatchRecord {
    const patch = this.#patches.get(patchNumber);
    if (patch === undefined) throw new UnknownPatchError(`no patch ${patchNumber}`);
    return patch;
  }
}

export class InMemoryConstantsSnapshotRepository implements ConstantsSnapshotRepository {
  readonly #patches: PatchRepository;
  readonly #snapshots = new Map<string, ConstantsSnapshot>();

  constructor(patches: PatchRepository) {
    this.#patches = patches;
  }

  async save(snapshot: ConstantsSnapshot): Promise<void> {
    if ((await this.#patches.get(snapshot.patchNumber)) === null) {
      throw new UnknownPatchError(`no patch ${snapshot.patchNumber}`);
    }
    this.#snapshots.set(`${snapshot.patchNumber}|${snapshot.resource}`, structuredClone(snapshot));
  }

  list(patchNumber: string): Promise<ConstantsSnapshot[]> {
    return Promise.resolve(
      structuredClone(
        [...this.#snapshots.values()]
          .filter((snapshot) => snapshot.patchNumber === patchNumber)
          .sort((a, b) => compareText(a.resource, b.resource)),
      ),
    );
  }
}
