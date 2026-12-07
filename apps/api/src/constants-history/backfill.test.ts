import { describe, expect, it } from 'vitest';
import { InMemoryConstantsSnapshotRepository, InMemoryPatchRepository } from '../patches/index.ts';
import { backfillConstants } from './backfill.ts';
import { fileBlobKey, type HistoryFile } from './github.ts';

const at = (iso: string) => new Date(iso);
const NOW = at('2026-12-08T00:00:00Z');

async function setup() {
  const patches = new InMemoryPatchRepository();
  await patches.insertMissing([
    { patchNumber: '7.41', releasedAt: at('2026-03-24T07:00:00Z') },
    { patchNumber: '7.41d', releasedAt: at('2026-06-04T07:00:00Z') },
    { patchNumber: '7.41f', releasedAt: at('2026-09-15T07:00:00Z') },
    { patchNumber: '7.42', releasedAt: at('2026-11-18T08:00:00Z') },
    { patchNumber: '7.42a', releasedAt: at('2026-11-24T08:00:00Z') },
  ]);
  // 7.42a was captured from OpenDota while current.
  await patches.markConstantsCaptured('7.42a', NOW);
  const constants = new InMemoryConstantsSnapshotRepository(patches);
  const read: string[] = [];
  const history = {
    allCommits: () =>
      Promise.resolve([
        { sha: 'c742', committedAt: at('2026-11-18T21:39:14Z'), message: 'build' },
        { sha: 'c741f', committedAt: at('2026-09-21T19:36:21Z'), message: 'build' },
        { sha: 'c741', committedAt: at('2026-03-25T13:10:09Z'), message: 'build' },
      ]),
    fileAt: (sha: string, file: HistoryFile) => {
      read.push(`${sha}/${file}`);
      return Promise.resolve(fileBlobKey(sha, file));
    },
  };
  const deps = { history, patches, constants, now: () => NOW };
  return { deps, patches, constants, read };
}

describe('backfillConstants', () => {
  it('fills the most recent patches with a commit of their own, with the commit kept', async () => {
    const { deps, constants, patches } = await setup();

    const outcome = await backfillConstants(deps, {
      limit: 1,
      include: [],
      refreshHistory: false,
    });

    expect(outcome.available.map((c) => c.patchNumber)).toEqual(['7.42', '7.41f', '7.41']);
    expect(outcome.filled.map((c) => c.patchNumber)).toEqual(['7.42']);
    const stored = await constants.list('7.42');
    expect(stored.map((s) => s.resource)).toEqual([
      'abilities',
      'ability_ids',
      'hero_abilities',
      'heroes',
      'items',
    ]);
    expect(stored[0]?.commit).toEqual({ sha: 'c742', committedAt: at('2026-11-18T21:39:14Z') });
    expect((await patches.get('7.42'))?.constantsCapturedAt).toEqual(NOW);
  });

  it('fills an included patch whatever the limit and says which have no commit', async () => {
    const { deps, read } = await setup();

    const outcome = await backfillConstants(deps, {
      limit: 0,
      include: ['7.41', '7.41d'],
      refreshHistory: false,
    });

    expect(outcome.filled.map((c) => c.patchNumber)).toEqual(['7.41']);
    expect(outcome.noCommit).toEqual(['7.41d']);
    expect(read).toHaveLength(5);
  });

  it('leaves alone a patch that already has a snapshot', async () => {
    const { deps } = await setup();
    await backfillConstants(deps, { limit: 5, include: [], refreshHistory: false });

    const again = await backfillConstants(deps, { limit: 5, include: [], refreshHistory: false });

    expect(again.filled).toEqual([]);
  });
});
