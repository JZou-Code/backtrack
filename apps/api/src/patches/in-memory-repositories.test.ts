import { describe, expect, it } from 'vitest';
import {
  InMemoryConstantsSnapshotRepository,
  InMemoryPatchRepository,
} from './in-memory-repositories.ts';
import { patchRepositoryContract } from './repository-contract.ts';

patchRepositoryContract('in-memory', () => {
  const patches = new InMemoryPatchRepository();
  return Promise.resolve({ patches, constants: new InMemoryConstantsSnapshotRepository(patches) });
});

describe('InMemoryPatchRepository', () => {
  it('can start with releases already in it', async () => {
    const releases = [{ patchNumber: '7.42', releasedAt: new Date('2026-11-18T08:00:00Z') }];

    expect(await new InMemoryPatchRepository(releases).list()).toEqual(releases);
  });
});
