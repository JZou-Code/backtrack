import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryMatchRepository, matchBlobKey, toMatchRows } from '../matches/index.ts';
import { METRICS_VERSION } from '../metrics/index.ts';
import { InMemoryConstantsSnapshotRepository, InMemoryPatchRepository } from '../patches/index.ts';
import { InMemoryBlobStore } from '../storage/index.ts';
import { fixtureMatch, fixtureText } from '../test-support/index.ts';
import {
  computeAndStoreMetrics,
  ensureMatchMetrics,
  loadGameConstants,
  type MetricsDeps,
} from './compute-step.ts';
import { InMemoryMatchMetricsRepository } from './repository.ts';

const MATCH_ID = 9124853730;
const T0 = new Date('2026-12-07T10:00:00Z');

let deps: MetricsDeps;
let blobs: InMemoryBlobStore;
let patches: InMemoryPatchRepository;
let constants: InMemoryConstantsSnapshotRepository;

async function snapshot(patch: string, heroName: string) {
  await patches.markConstantsCaptured(patch, T0);
  for (const [resource, body] of [
    ['heroes', { '7': { id: 7, name: 'npc_dota_hero_earthshaker', localized_name: heroName } }],
    ['items', { blink: { id: 1, dname: 'Blink Dagger', cost: 2250 } }],
  ] as const) {
    const blobKey = `opendota/constants/${patch}/${resource}.json`;
    await blobs.put(blobKey, JSON.stringify(body));
    await constants.save({ patchNumber: patch, resource, blobKey, capturedAt: T0 });
  }
}

beforeEach(async () => {
  const matches = new InMemoryMatchRepository();
  blobs = new InMemoryBlobStore();
  patches = new InMemoryPatchRepository([
    { patchNumber: '7.42', releasedAt: new Date('2026-11-18T08:00:00Z') },
    { patchNumber: '7.42a', releasedAt: new Date('2026-11-24T08:00:00Z') },
  ]);
  constants = new InMemoryConstantsSnapshotRepository(patches);
  deps = {
    matches,
    blobs,
    patches,
    constants,
    metrics: new InMemoryMatchMetricsRepository(matches),
    now: () => T0,
  };
  const rows = toMatchRows(fixtureMatch('match-parsed.json'), {
    rawBlobKey: matchBlobKey(MATCH_ID),
    fetchedAt: T0,
    patchNumber: '7.42',
  });
  await matches.save(rows.match, rows.players);
  await blobs.put(matchBlobKey(MATCH_ID), fixtureText('match-parsed.json'));
});

describe('computeAndStoreMetrics', () => {
  it('computes the metrics from the stored blob and stores them', async () => {
    await snapshot('7.42a', 'Earthshaker');

    const outcome = await computeAndStoreMetrics(MATCH_ID, deps);

    expect(outcome.action).toBe('computed');
    const stored = await deps.metrics.get(MATCH_ID);
    expect(stored).toMatchObject({
      matchId: MATCH_ID,
      metricsVersion: METRICS_VERSION,
      constantsPatch: '7.42a',
      computedAt: T0,
    });
    expect(stored?.metrics.players[0]?.heroName).toBe('Earthshaker');
  });

  it('computes with no constants when none are stored, and says so', async () => {
    await computeAndStoreMetrics(MATCH_ID, deps);

    expect((await deps.metrics.get(MATCH_ID))?.constantsPatch).toBeNull();
  });

  it('skips a match that is not stored', async () => {
    expect(await computeAndStoreMetrics(1, deps)).toEqual({
      action: 'skipped',
      matchId: 1,
      reason: 'unknown_match',
    });
  });

  it('fails when the blob is missing or is not a match', async () => {
    await blobs.put(matchBlobKey(MATCH_ID), '{"match_id":"no"}');

    expect(await computeAndStoreMetrics(MATCH_ID, deps)).toMatchObject({
      action: 'failed',
      matchId: MATCH_ID,
    });
    expect(await deps.metrics.get(MATCH_ID)).toBeNull();
  });
});

describe('loadGameConstants', () => {
  it("uses the snapshot of the match's own patch when there is one", async () => {
    await snapshot('7.42', 'Own patch');
    await snapshot('7.42a', 'Latest');

    const loaded = await loadGameConstants(deps, '7.42');

    expect(loaded.patchNumber).toBe('7.42');
    expect(loaded.heroesById.get(7)?.localizedName).toBe('Own patch');
  });

  it('uses the latest snapshot otherwise', async () => {
    await snapshot('7.42', 'Older');
    await snapshot('7.42a', 'Latest');

    expect((await loadGameConstants(deps, '7.08')).patchNumber).toBe('7.42a');
    expect((await loadGameConstants(deps, null)).patchNumber).toBe('7.42a');
  });

  it('uses the nearest later snapshot before the newest', async () => {
    await patches.insertMissing([
      { patchNumber: '7.41', releasedAt: new Date('2026-03-24T07:00:00Z') },
    ]);
    await snapshot('7.42', 'Nearest later');
    await snapshot('7.42a', 'Latest');

    expect((await loadGameConstants(deps, '7.41')).patchNumber).toBe('7.42');
  });

  it('names abilities only when asked to', async () => {
    await snapshot('7.42', 'Own patch');
    for (const [resource, body] of [
      ['ability_ids', { '5003': 'antimage_mana_break' }],
      ['abilities', { antimage_mana_break: { dname: 'Mana Break' } }],
    ] as const) {
      const blobKey = `opendota/constants/7.42/${resource}.json`;
      await blobs.put(blobKey, JSON.stringify(body));
      await constants.save({ patchNumber: '7.42', resource, blobKey, capturedAt: T0 });
    }

    expect((await loadGameConstants(deps, '7.42')).abilityNames.size).toBe(0);
    expect(
      (await loadGameConstants(deps, '7.42', { abilityNames: true })).abilityNames.get(5003),
    ).toBe('Mana Break');
  });

  it('gives empty constants when no snapshot is stored', async () => {
    expect((await loadGameConstants(deps, '7.42')).patchNumber).toBeNull();
  });
});

describe('ensureMatchMetrics', () => {
  it('keeps metrics of the current version without reading the blob', async () => {
    await computeAndStoreMetrics(MATCH_ID, deps);
    await blobs.put(matchBlobKey(MATCH_ID), 'not json');

    expect(await ensureMatchMetrics(MATCH_ID, deps)).toEqual({
      action: 'current',
      matchId: MATCH_ID,
      metricsVersion: METRICS_VERSION,
    });
  });

  it('computes again from the blob when the stored version is older', async () => {
    await computeAndStoreMetrics(MATCH_ID, deps);
    const stored = await deps.metrics.get(MATCH_ID);
    if (stored === null) throw new Error('nothing stored');
    await deps.metrics.save({
      ...stored,
      metricsVersion: METRICS_VERSION - 1,
      metrics: { ...stored.metrics, metricsVersion: METRICS_VERSION - 1 },
    });

    const outcome = await ensureMatchMetrics(MATCH_ID, deps);

    expect(outcome.action).toBe('computed');
    expect((await deps.metrics.get(MATCH_ID))?.metricsVersion).toBe(METRICS_VERSION);
  });

  it("computes again when a snapshot of the match's own patch has been stored since", async () => {
    await snapshot('7.42a', 'Latest');
    await computeAndStoreMetrics(MATCH_ID, deps);
    expect((await deps.metrics.get(MATCH_ID))?.constantsPatch).toBe('7.42a');
    await snapshot('7.42', 'Own patch');

    expect((await ensureMatchMetrics(MATCH_ID, deps)).action).toBe('computed');
    expect((await deps.metrics.get(MATCH_ID))?.constantsPatch).toBe('7.42');
  });

  it('computes metrics that were never stored', async () => {
    expect((await ensureMatchMetrics(MATCH_ID, deps)).action).toBe('computed');
  });
});
