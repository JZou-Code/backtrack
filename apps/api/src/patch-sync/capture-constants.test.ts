import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError, RetryableError } from '../http-client/index.ts';
import type { ConstantsResource, OpenDotaApi } from '../opendota/index.ts';
import { InMemoryConstantsSnapshotRepository, InMemoryPatchRepository } from '../patches/index.ts';
import { InMemoryBlobStore } from '../storage/index.ts';
import { TEST_START } from '../test-support/index.ts';
import { captureConstants, type CaptureConstantsDeps } from './capture-constants.ts';

const RATE = { remainingMinute: 50, remainingDay: 2900 };

let patches: InMemoryPatchRepository;
let constants: InMemoryConstantsSnapshotRepository;
let blobs: InMemoryBlobStore;
let getConstants: ReturnType<typeof vi.fn<OpenDotaApi['getConstants']>>;
let deps: CaptureConstantsDeps;

const visit = (patchNumber = '7.42a') =>
  captureConstants({ type: 'capture_constants', patchNumber }, deps);

const bodyFor = (resource: ConstantsResource) => `{"resource":"${resource}"}`;

beforeEach(() => {
  patches = new InMemoryPatchRepository([
    { patchNumber: '7.42', releasedAt: new Date(1794988800 * 1000) },
    { patchNumber: '7.42a', releasedAt: new Date(1795507200 * 1000) },
  ]);
  constants = new InMemoryConstantsSnapshotRepository(patches);
  blobs = new InMemoryBlobStore();
  getConstants = vi.fn<OpenDotaApi['getConstants']>((resource) =>
    Promise.resolve({ constants: {}, raw: bodyFor(resource), rateLimit: RATE }),
  );
  deps = { openDota: { getConstants }, patches, constants, blobs, now: () => new Date(TEST_START) };
});

describe('captureConstants', () => {
  it('stores every resource for the current patch and marks it captured', async () => {
    const outcome = await visit();

    expect(outcome).toEqual({
      action: 'captured',
      patchNumber: '7.42a',
      resources: ['heroes', 'items', 'abilities', 'hero_abilities', 'ability_ids'],
    });
    expect(blobs.keys()).toEqual([
      'opendota/constants/7.42a/abilities.json',
      'opendota/constants/7.42a/ability_ids.json',
      'opendota/constants/7.42a/hero_abilities.json',
      'opendota/constants/7.42a/heroes.json',
      'opendota/constants/7.42a/items.json',
    ]);
    expect(
      new TextDecoder().decode(
        (await blobs.get('opendota/constants/7.42a/heroes.json')) ?? new Uint8Array(),
      ),
    ).toBe(bodyFor('heroes'));
    expect(await constants.list('7.42a')).toEqual(
      ['abilities', 'ability_ids', 'hero_abilities', 'heroes', 'items'].map((resource) => ({
        patchNumber: '7.42a',
        resource,
        blobKey: `opendota/constants/7.42a/${resource}.json`,
        capturedAt: new Date(TEST_START),
      })),
    );
    expect((await patches.get('7.42a'))?.constantsCapturedAt).toEqual(new Date(TEST_START));
  });

  it('does nothing for a patch that is no longer the latest', async () => {
    expect(await visit('7.42')).toEqual({
      action: 'skipped',
      patchNumber: '7.42',
      reason: 'not_latest',
    });
    expect(getConstants).not.toHaveBeenCalled();
    expect(await constants.list('7.42')).toEqual([]);
  });

  it('does nothing for a patch it does not know', async () => {
    expect(await visit('7.99')).toMatchObject({ action: 'skipped', reason: 'not_latest' });
  });

  it('does nothing once the patch is captured', async () => {
    await visit();

    expect(await visit()).toEqual({
      action: 'skipped',
      patchNumber: '7.42a',
      reason: 'already_captured',
    });
    expect(getConstants).toHaveBeenCalledTimes(5);
  });

  it('fetches a resource added to the list after the patch was captured', async () => {
    await visit();
    const all = await constants.list('7.42a');
    const fresh = new InMemoryConstantsSnapshotRepository(patches);
    for (const snapshot of all.filter((s) => s.resource !== 'ability_ids')) {
      await fresh.save(snapshot);
    }
    deps.constants = fresh;
    getConstants.mockClear();

    expect(await visit()).toEqual({
      action: 'captured',
      patchNumber: '7.42a',
      resources: ['ability_ids'],
    });
    expect(getConstants).toHaveBeenCalledTimes(1);
  });

  it('fetches only the resources an earlier visit did not store', async () => {
    getConstants.mockRejectedValueOnce(new RetryableError('OpenDota answered HTTP 429'));
    await expect(visit()).rejects.toThrow(RetryableError);
    expect((await patches.get('7.42a'))?.constantsCapturedAt).toBeNull();
    getConstants.mockClear();
    await constants.save({
      patchNumber: '7.42a',
      resource: 'heroes',
      blobKey: 'opendota/constants/7.42a/heroes.json',
      capturedAt: new Date(TEST_START),
    });

    const outcome = await visit();

    expect(outcome).toEqual({
      action: 'captured',
      patchNumber: '7.42a',
      resources: ['items', 'abilities', 'hero_abilities', 'ability_ids'],
    });
    expect(getConstants.mock.calls.map(([resource]) => resource)).toEqual([
      'items',
      'abilities',
      'hero_abilities',
      'ability_ids',
    ]);
  });

  it('reports a failure that will not pass on retry, and does not mark the patch', async () => {
    getConstants
      .mockResolvedValueOnce({ constants: {}, raw: '{}', rateLimit: RATE })
      .mockRejectedValueOnce(
        new NotFoundError('OpenDota GET /api/constants/items answered HTTP 404'),
      );

    expect(await visit()).toEqual({
      action: 'failed',
      patchNumber: '7.42a',
      resources: ['heroes'],
      reason: 'OpenDota GET /api/constants/items answered HTTP 404',
    });
    expect((await patches.get('7.42a'))?.constantsCapturedAt).toBeNull();
    expect((await constants.list('7.42a')).map((s) => s.resource)).toEqual(['heroes']);
  });
});
