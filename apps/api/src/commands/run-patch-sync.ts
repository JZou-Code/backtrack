import { workHandlers, type WorkDeps, type WorkMessage, type WorkResult } from '../app/index.ts';
import type { CaptureConstantsOutcome, FetchPatchNotesOutcome } from '../patch-sync/index.ts';
import { syncPatchesMessage, type SyncPatchesOutcome } from '../patch-sync/index.ts';
import type { DrainableQueue } from '../queue/index.ts';
import type { ValveCall } from '../valve/index.ts';
import { runWorker, type Sleep } from '../worker/index.ts';
import { errorText, type CallLog } from './run-match.ts';

export interface PatchSyncSummary {
  // Patches marked to have their notes recorded again from the stored blobs.
  notesReloaded: number;
  patchesKnown: number;
  newPatches: string[];
  notesQueued: number;
  notesLoaded: number;
  notesLoadedFromBlob: number;
  noteRowsWritten: number;
  // Every patch Valve has no notes for, not only the ones found this run.
  patchesWithoutNotes: string[];
  notesFailed: { patchNumber: string; reason: string }[];
  notesStillMissing: string[];
  currentPatch: string | null;
  constantsCapturedAt: Date | null;
  constantsFetchedThisRun: string[];
  constantsError: string | null;
  matchesBackfilled: number;
  matchesWithoutPatch: number;
  valveCalls: number;
  openDotaCalls: number;
  rateLimit: CallLog['lastRateLimit'];
  handled: number;
  errors: number;
  dropped: number;
  elapsedSeconds: number;
}

export interface RunPatchSyncOptions {
  deps: WorkDeps;
  queue: DrainableQueue<WorkMessage>;
  openDotaLog: CallLog;
  valveLog: { readonly calls: readonly ValveCall[] };
  reloadNotes?: boolean;
  sleep: Sleep;
  log: (line: string) => void;
}

export function describeSync(outcome: SyncPatchesOutcome): string {
  const held =
    outcome.notesHeldBack > 0 ? `, ${outcome.notesHeldBack} held for a follow-up run` : '';
  const constants =
    outcome.constantsQueued === null
      ? 'no constants snapshot needed'
      : `constants snapshot queued for ${outcome.constantsQueued}`;
  return (
    `sync: ${outcome.listed} patches listed, ${outcome.newPatches.length} new, ` +
    `${outcome.notesQueued.length} notes requests queued${held}, ${constants}, ` +
    `${outcome.matchesBackfilled} matches given a patch`
  );
}

export function describeNotes(outcome: FetchPatchNotesOutcome): string {
  switch (outcome.action) {
    case 'loaded':
      return `notes ${outcome.patchNumber}: ${outcome.rows} rows${outcome.fromBlob ? ' from the stored blob' : ''}`;
    case 'not_found':
      return `notes ${outcome.patchNumber}: Valve has none`;
    case 'skipped':
      return `notes ${outcome.patchNumber}: nothing to do, ${outcome.reason === 'already_fetched' ? 'already fetched' : 'unknown patch'}`;
    case 'failed':
      return `notes ${outcome.patchNumber} failed: ${outcome.reason}`;
  }
}

export function describeConstants(outcome: CaptureConstantsOutcome): string {
  switch (outcome.action) {
    case 'captured':
      return `constants ${outcome.patchNumber}: stored ${outcome.resources.join(', ') || 'nothing new'}`;
    case 'skipped':
      return `constants ${outcome.patchNumber}: nothing to do, ${outcome.reason === 'already_captured' ? 'already captured' : 'not the current patch'}`;
    case 'failed':
      return `constants ${outcome.patchNumber} failed: ${outcome.reason}`;
  }
}

export async function runPatchSync(options: RunPatchSyncOptions): Promise<PatchSyncSummary> {
  const { deps, queue, sleep, log } = options;
  const started = deps.now();
  const results: WorkResult[] = [];

  const notesReloaded = options.reloadNotes === true ? await deps.patches.forgetNotes() : 0;
  if (notesReloaded > 0) log(`reload: ${notesReloaded} patches will have their notes read again`);
  await queue.send(syncPatchesMessage());
  const stats = await runWorker({
    queue,
    handlers: workHandlers(deps, (result) => {
      results.push(result);
      if (result.type === 'sync_patches') log(describeSync(result.outcome));
      if (result.type === 'fetch_patch_notes') log(describeNotes(result.outcome));
      if (result.type === 'capture_constants') log(describeConstants(result.outcome));
    }),
    now: deps.now,
    sleep,
    onError: (message, error, receiveCount) =>
      log(`${message.type} error, comes back later (${receiveCount} so far): ${errorText(error)}`),
    onDropped: (message, reason) => log(`${message.type} dropped: ${reason}`),
  });

  const syncs = results.flatMap((r) => (r.type === 'sync_patches' ? [r.outcome] : []));
  const notes = results.flatMap((r) => (r.type === 'fetch_patch_notes' ? [r.outcome] : []));
  const captures = results.flatMap((r) => (r.type === 'capture_constants' ? [r.outcome] : []));
  const loaded = notes.flatMap((n) => (n.action === 'loaded' ? [n] : []));
  const patches = await deps.patches.listAll();
  const currentPatch = syncs.at(-1)?.currentPatch ?? null;
  const current = patches.find((patch) => patch.patchNumber === currentPatch);
  const lastCapture = captures.at(-1);

  return {
    notesReloaded,
    patchesKnown: patches.length,
    newPatches: syncs.flatMap((s) => s.newPatches),
    notesQueued: syncs.reduce((sum, s) => sum + s.notesQueued.length, 0),
    notesLoaded: loaded.length,
    notesLoadedFromBlob: loaded.filter((n) => n.fromBlob).length,
    noteRowsWritten: loaded.reduce((sum, n) => sum + n.rows, 0),
    patchesWithoutNotes: patches
      .filter((patch) => patch.notesStatus === 'not_found')
      .map((patch) => patch.patchNumber),
    notesFailed: notes.flatMap((n) =>
      n.action === 'failed' ? [{ patchNumber: n.patchNumber, reason: n.reason }] : [],
    ),
    notesStillMissing: patches
      .filter((patch) => patch.notesFetchedAt === null)
      .map((patch) => patch.patchNumber),
    currentPatch,
    constantsCapturedAt: current?.constantsCapturedAt ?? null,
    constantsFetchedThisRun: captures.flatMap((c) => (c.action === 'skipped' ? [] : c.resources)),
    constantsError: lastCapture?.action === 'failed' ? lastCapture.reason : null,
    matchesBackfilled: syncs.reduce((sum, s) => sum + s.matchesBackfilled, 0),
    matchesWithoutPatch: syncs.at(-1)?.matchesWithoutPatch ?? 0,
    valveCalls: options.valveLog.calls.length,
    openDotaCalls: options.openDotaLog.calls.length,
    rateLimit: options.openDotaLog.lastRateLimit,
    handled: stats.handled,
    errors: stats.errors,
    dropped: stats.dropped,
    elapsedSeconds: Math.round((deps.now().getTime() - started.getTime()) / 1000),
  };
}

function listOrNone(values: readonly string[]): string {
  return values.length === 0 ? 'none' : `${values.length} (${values.join(', ')})`;
}

export function formatPatchSyncSummary(summary: PatchSyncSummary): string {
  const limit = summary.rateLimit;
  const snapshot =
    summary.constantsCapturedAt === null
      ? `not captured${summary.constantsError === null ? '' : `: ${summary.constantsError}`}`
      : `captured at ${summary.constantsCapturedAt.toISOString()}`;
  return [
    ...(summary.notesReloaded > 0 ? [`Notes reloaded: ${summary.notesReloaded}`] : []),
    `Patches known: ${summary.patchesKnown}`,
    `New patches: ${summary.newPatches.length}`,
    `Notes requests sent: ${summary.notesQueued}`,
    `Notes fetched this run: ${summary.notesLoaded} (${summary.notesLoadedFromBlob} from stored blobs)`,
    `Note rows written: ${summary.noteRowsWritten}`,
    `Patches with no notes from Valve: ${listOrNone(summary.patchesWithoutNotes)}`,
    `Notes that failed: ${summary.notesFailed.length === 0 ? 'none' : summary.notesFailed.map((f) => `${f.patchNumber} (${f.reason})`).join('; ')}`,
    `Patches still without notes: ${listOrNone(summary.notesStillMissing)}`,
    `Current patch: ${summary.currentPatch ?? 'none'}`,
    `Constants snapshot: ${snapshot}`,
    `Constants fetched this run: ${summary.constantsFetchedThisRun.join(', ') || 'none'}`,
    `Matches given a patch: ${summary.matchesBackfilled}, still without one: ${summary.matchesWithoutPatch}`,
    `Valve calls: ${summary.valveCalls}`,
    `OpenDota calls: ${summary.openDotaCalls}, left: ${limit?.remainingMinute ?? 'unknown'} this minute, ${limit?.remainingDay ?? 'unknown'} today`,
    `Messages handled: ${summary.handled}, errors: ${summary.errors}, dropped: ${summary.dropped}`,
    `Time: ${summary.elapsedSeconds} s`,
  ].join('\n');
}

export function patchSyncExitCode(summary: PatchSyncSummary): number {
  const failed =
    summary.dropped > 0 || summary.notesFailed.length > 0 || summary.constantsError !== null;
  return failed ? 1 : 0;
}
