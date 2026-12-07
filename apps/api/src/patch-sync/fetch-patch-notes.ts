import { NotFoundError, RemoteError } from '../http-client/index.ts';
import type { PatchRepository } from '../patches/index.ts';
import type { Clock } from '../queue/index.ts';
import type { BlobStore } from '../storage/index.ts';
import {
  flattenPatchNotes,
  parsePatchNotes,
  type PatchNoteRow,
  type ValveApi,
} from '../valve/index.ts';
import { patchNotesBlobKey, type FetchPatchNotesMessage } from './messages.ts';

export interface FetchPatchNotesDeps {
  valve: Pick<ValveApi, 'getPatchNotesRaw'>;
  patches: PatchRepository;
  blobs: BlobStore;
  now: Clock;
}

export type FetchPatchNotesOutcome =
  | { action: 'skipped'; patchNumber: string; reason: 'unknown_patch' | 'already_fetched' }
  | { action: 'loaded'; patchNumber: string; rows: number; fromBlob: boolean }
  | { action: 'not_found'; patchNumber: string }
  // Nothing is recorded, so the next sync asks again. A stored blob is read instead of Valve.
  | { action: 'failed'; patchNumber: string; reason: string };

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function fetchPatchNotes(
  message: FetchPatchNotesMessage,
  deps: FetchPatchNotesDeps,
): Promise<FetchPatchNotesOutcome> {
  const { patchNumber } = message;
  const patch = await deps.patches.get(patchNumber);
  if (patch === null) return { action: 'skipped', patchNumber, reason: 'unknown_patch' };
  if (patch.notesFetchedAt !== null) {
    return { action: 'skipped', patchNumber, reason: 'already_fetched' };
  }

  const blobKey = patchNotesBlobKey(patchNumber);
  const stored = await deps.blobs.get(blobKey);
  let body: unknown;
  if (stored !== null) {
    try {
      body = JSON.parse(new TextDecoder().decode(stored));
    } catch {
      return { action: 'failed', patchNumber, reason: `the blob ${blobKey} is not JSON` };
    }
  } else {
    try {
      const fetched = await deps.valve.getPatchNotesRaw(patchNumber);
      await deps.blobs.put(blobKey, fetched.raw);
      body = fetched.body;
    } catch (error) {
      if (error instanceof NotFoundError) {
        await deps.patches.recordNotes(
          patchNumber,
          { status: 'not_found', blobKey: null },
          deps.now(),
        );
        return { action: 'not_found', patchNumber };
      }
      if (error instanceof RemoteError && error.retryable) throw error;
      return { action: 'failed', patchNumber, reason: reasonOf(error) };
    }
  }

  let rows: PatchNoteRow[];
  try {
    rows = flattenPatchNotes(parsePatchNotes(body, patchNumber));
  } catch (error) {
    return { action: 'failed', patchNumber, reason: reasonOf(error) };
  }
  // A document with no notes, such as one that only points to a separate web page.
  if (rows.length === 0) {
    await deps.patches.recordNotes(patchNumber, { status: 'not_found', blobKey }, deps.now());
    return { action: 'not_found', patchNumber };
  }
  await deps.patches.recordNotes(patchNumber, { status: 'loaded', blobKey, rows }, deps.now());
  return { action: 'loaded', patchNumber, rows: rows.length, fromBlob: stored !== null };
}
