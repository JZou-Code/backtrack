import type { MatchRepository, PatchNumberUpdate } from '../matches/index.ts';
import { CONSTANTS_RESOURCES } from '../opendota/index.ts';
import type { ConstantsSnapshotRepository, PatchRepository } from '../patches/index.ts';
import { MAX_DELAY_SECONDS, type Clock, type SendOptions } from '../queue/index.ts';
import { patchAt, type ValveApi } from '../valve/index.ts';
import {
  captureConstantsMessage,
  fetchPatchNotesMessage,
  syncPatchesMessage,
  type PatchSyncMessage,
  type SyncPatchesMessage,
} from './messages.ts';

export interface SyncPatchesDeps {
  valve: Pick<ValveApi, 'listPatches'>;
  patches: PatchRepository;
  constants: Pick<ConstantsSnapshotRepository, 'list'>;
  matches: Pick<MatchRepository, 'listWithoutPatch' | 'setPatchNumbers'>;
  queue: { send(message: PatchSyncMessage, options?: SendOptions): Promise<void> };
  now: Clock;
  notesSpacingSeconds: number;
}

export interface SyncPatchesOutcome {
  listed: number;
  newPatches: string[];
  // Newest first, in the order they will reach Valve.
  notesQueued: string[];
  // Patches without notes left for the follow-up run.
  notesHeldBack: number;
  followUpQueued: boolean;
  currentPatch: string | null;
  constantsQueued: string | null;
  matchesBackfilled: number;
  matchesWithoutPatch: number;
}

// How many notes requests fit within the longest SQS delay, leaving room for the follow-up.
export function notesBatchSize(spacingSeconds: number): number {
  return Math.floor((MAX_DELAY_SECONDS - spacingSeconds) / spacingSeconds) + 1;
}

export async function syncPatches(
  _message: SyncPatchesMessage,
  deps: SyncPatchesDeps,
): Promise<SyncPatchesOutcome> {
  const now = deps.now();
  const listed = await deps.valve.listPatches();
  const newPatches = await deps.patches.insertMissing(
    listed.map((patch) => ({ patchNumber: patch.patchNumber, releasedAt: patch.releasedAt })),
  );
  const known = await deps.patches.listAll();

  const withoutNotes = known.filter((patch) => patch.notesFetchedAt === null).reverse();
  const batch = withoutNotes.slice(0, notesBatchSize(deps.notesSpacingSeconds));
  for (const [index, patch] of batch.entries()) {
    await deps.queue.send(fetchPatchNotesMessage(patch.patchNumber), {
      delaySeconds: index * deps.notesSpacingSeconds,
    });
  }
  const notesHeldBack = withoutNotes.length - batch.length;
  if (notesHeldBack > 0) {
    await deps.queue.send(syncPatchesMessage(), { delaySeconds: MAX_DELAY_SECONDS });
  }

  const current = patchAt(now, known);
  let constantsQueued: string | null = null;
  const missingResource =
    current !== null &&
    current.constantsCapturedAt !== null &&
    (await deps.constants.list(current.patchNumber)).length < CONSTANTS_RESOURCES.length;
  if (current !== null && (current.constantsCapturedAt === null || missingResource)) {
    await deps.queue.send(captureConstantsMessage(current.patchNumber));
    constantsQueued = current.patchNumber;
  }

  const updates: PatchNumberUpdate[] = [];
  const withoutPatch = await deps.matches.listWithoutPatch();
  for (const match of withoutPatch) {
    const patch = patchAt(match.startTime, known);
    if (patch !== null) updates.push({ matchId: match.matchId, patchNumber: patch.patchNumber });
  }
  const matchesBackfilled = await deps.matches.setPatchNumbers(updates);

  return {
    listed: listed.length,
    newPatches,
    notesQueued: batch.map((patch) => patch.patchNumber),
    notesHeldBack,
    followUpQueued: notesHeldBack > 0,
    currentPatch: current?.patchNumber ?? null,
    constantsQueued,
    matchesBackfilled,
    matchesWithoutPatch: withoutPatch.length - matchesBackfilled,
  };
}
