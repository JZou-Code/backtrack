import type { MatchRepository } from '../matches/index.ts';
import {
  computeMatchMetrics,
  EMPTY_CONSTANTS,
  METRICS_VERSION,
  parseGameConstants,
  type GameConstants,
  type MatchMetrics,
} from '../metrics/index.ts';
import { snapshotPatchFor } from '../constants-history/index.ts';
import { matchSchema } from '../opendota/index.ts';
import type {
  ConstantsSnapshot,
  ConstantsSnapshotRepository,
  PatchRepository,
} from '../patches/index.ts';
import type { Clock } from '../queue/index.ts';
import type { BlobStore } from '../storage/index.ts';
import type { MatchMetricsRepository } from './repository.ts';

export interface MetricsDeps {
  matches: Pick<MatchRepository, 'get'>;
  blobs: BlobStore;
  patches: Pick<PatchRepository, 'listAll'>;
  constants: ConstantsSnapshotRepository;
  metrics: MatchMetricsRepository;
  now: Clock;
}

export type MetricsOutcome =
  | { action: 'computed'; matchId: number; metrics: MatchMetrics }
  | { action: 'current'; matchId: number; metricsVersion: number }
  | { action: 'skipped'; matchId: number; reason: 'unknown_match' }
  | { action: 'failed'; matchId: number; reason: string };

async function readJson(blobs: BlobStore, key: string): Promise<unknown> {
  const bytes = await blobs.get(key);
  if (bytes === null) throw new Error(`the blob ${key} is missing`);
  return JSON.parse(new TextDecoder().decode(bytes));
}

// The snapshot of the match's own patch when there is one, otherwise the latest snapshot.
// The snapshot of the match's own patch, else of the nearest later patch, else the newest. An
// older snapshot is never used: costs and abilities change at patches, and a later snapshot was
// checked to be closer on the stored matches (docs/data-sources.md).
export async function constantsPatchFor(
  deps: Pick<MetricsDeps, 'patches'>,
  matchPatch: string | null,
): Promise<string | null> {
  const patches = await deps.patches.listAll();
  const captured = new Set(
    patches.filter((p) => p.constantsCapturedAt !== null).map((p) => p.patchNumber),
  );
  return snapshotPatchFor(
    matchPatch,
    patches.map((p) => p.patchNumber),
    captured,
  );
}

// abilityNames: also read the ability files, which are large, to name abilities in patch notes.
export async function loadGameConstants(
  deps: Pick<MetricsDeps, 'patches' | 'constants' | 'blobs'>,
  matchPatch: string | null,
  options: { abilityNames?: boolean } = {},
): Promise<GameConstants> {
  const chosen = await constantsPatchFor(deps, matchPatch);
  if (chosen === null) return EMPTY_CONSTANTS;
  const snapshots = await deps.constants.list(chosen);
  const read = async (resource: ConstantsSnapshot['resource']): Promise<unknown> => {
    const snapshot = snapshots.find((s) => s.resource === resource);
    return snapshot === undefined ? {} : readJson(deps.blobs, snapshot.blobKey);
  };
  return parseGameConstants(
    chosen,
    await read('heroes'),
    await read('items'),
    options.abilityNames === true ? await read('ability_ids') : {},
    options.abilityNames === true ? await read('abilities') : {},
  );
}

// Computes the metrics from the stored match blob and stores them. Never calls OpenDota.
export async function computeAndStoreMetrics(
  matchId: number,
  deps: MetricsDeps,
): Promise<MetricsOutcome> {
  const row = await deps.matches.get(matchId);
  if (row === null) return { action: 'skipped', matchId, reason: 'unknown_match' };

  let metrics: MatchMetrics;
  try {
    const match = matchSchema.parse(await readJson(deps.blobs, row.rawBlobKey));
    metrics = computeMatchMetrics(
      match,
      await loadGameConstants(deps, row.patchNumber),
      row.patchNumber,
    );
  } catch (error) {
    return {
      action: 'failed',
      matchId,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  await deps.metrics.save({
    matchId,
    metricsVersion: metrics.metricsVersion,
    constantsPatch: metrics.constantsPatch,
    computedAt: deps.now(),
    metrics,
  });
  return { action: 'computed', matchId, metrics };
}

// Returns the stored metrics when they are of the current version and were computed with the
// snapshot the match would use now, else computes them again.
export async function ensureMatchMetrics(
  matchId: number,
  deps: MetricsDeps,
): Promise<MetricsOutcome> {
  const stored = await deps.metrics.get(matchId);
  if (stored !== null && stored.metricsVersion >= METRICS_VERSION) {
    // A snapshot stored since, closer to the match's patch, makes the stored metrics stale too.
    const row = await deps.matches.get(matchId);
    const wanted = row === null ? null : await constantsPatchFor(deps, row.patchNumber);
    if (wanted === null || wanted === stored.constantsPatch) {
      return { action: 'current', matchId, metricsVersion: stored.metricsVersion };
    }
  }
  return computeAndStoreMetrics(matchId, deps);
}
