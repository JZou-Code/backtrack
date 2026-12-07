import { describe, expect, it } from 'vitest';
import { selectSnapshotCommits, snapshotPatchFor } from './select.ts';

const at = (iso: string) => new Date(iso);
const commit = (sha: string, iso: string) => ({ sha, committedAt: at(iso), message: sha });

// The 7.41 releases and the commits that changed build/items.json around them, as on GitHub.
const PATCHES = [
  { patchNumber: '7.40c', releasedAt: at('2026-01-21T08:00:00Z') },
  { patchNumber: '7.41', releasedAt: at('2026-03-24T07:00:00Z') },
  { patchNumber: '7.41c', releasedAt: at('2026-05-06T07:00:00Z') },
  { patchNumber: '7.41d', releasedAt: at('2026-06-04T07:00:00Z') },
  { patchNumber: '7.41f', releasedAt: at('2026-09-15T07:00:00Z') },
  { patchNumber: '7.42', releasedAt: at('2026-11-18T08:00:00Z') },
];
const COMMITS = [
  commit('build-740', '2025-12-16T00:54:36Z'),
  commit('build-741', '2026-03-25T13:10:09Z'),
  commit('build-741f', '2026-09-19T10:00:00Z'),
  commit('fix-741f', '2026-09-21T19:36:21Z'),
  commit('build-742', '2026-11-18T21:39:14Z'),
];

describe('selectSnapshotCommits', () => {
  it('takes the last commit between a release and the next one', () => {
    expect(selectSnapshotCommits(PATCHES, COMMITS).map((c) => [c.patchNumber, c.sha])).toEqual([
      ['7.41', 'build-741'],
      ['7.41f', 'fix-741f'],
      ['7.42', 'build-742'],
    ]);
  });

  it('gives no snapshot to a patch the repository was not rebuilt for', () => {
    const patches = selectSnapshotCommits(PATCHES, COMMITS).map((c) => c.patchNumber);

    expect(patches).not.toContain('7.40c');
    expect(patches).not.toContain('7.41d');
  });

  it('does not take a commit made before the release, even minutes before', () => {
    const early = [commit('early', '2026-11-18T07:59:00Z')];

    expect(selectSnapshotCommits(PATCHES, early).map((c) => c.patchNumber)).toEqual(['7.41f']);
  });
});

describe('snapshotPatchFor', () => {
  const order = PATCHES.map((p) => p.patchNumber);
  const captured = new Set(['7.41', '7.41f', '7.42']);

  it('uses the match patch when it has a snapshot', () => {
    expect(snapshotPatchFor('7.41', order, captured)).toBe('7.41');
  });

  it('uses the nearest later snapshot, never an earlier one', () => {
    expect(snapshotPatchFor('7.41d', order, captured)).toBe('7.41f');
    expect(snapshotPatchFor('7.40c', order, captured)).toBe('7.41');
  });

  it('uses the newest for a match with no patch, or after the last snapshot', () => {
    expect(snapshotPatchFor(null, order, captured)).toBe('7.42');
    expect(snapshotPatchFor('7.99', order, captured)).toBe('7.42');
    expect(snapshotPatchFor('7.42', order, new Set(['7.41']))).toBe('7.41');
  });

  it('gives null when nothing is captured', () => {
    expect(snapshotPatchFor('7.41', order, new Set())).toBeNull();
  });
});
