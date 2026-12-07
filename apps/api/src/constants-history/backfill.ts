import type { ConstantsSnapshotRepository, PatchRepository } from '../patches/index.ts';
import type { Clock } from '../queue/index.ts';
import { HISTORY_FILES, type DotaconstantsHistory } from './github.ts';
import { selectSnapshotCommits, type SnapshotCommit } from './select.ts';

export interface BackfillDeps {
  history: Pick<DotaconstantsHistory, 'allCommits' | 'fileAt'>;
  patches: PatchRepository;
  constants: ConstantsSnapshotRepository;
  now: Clock;
}

export interface BackfillOptions {
  // How many patches without a snapshot to fill, most recent first.
  limit: number;
  // Patches filled whatever the limit, such as those of stored matches.
  include: readonly string[];
  // Reads the commit list from GitHub again instead of from the stored pages.
  refreshHistory: boolean;
}

export interface BackfillOutcome {
  // Patches with a commit of their own, newest first.
  available: SnapshotCommit[];
  filled: SnapshotCommit[];
  // Asked for in include but with no commit of their own in the repository.
  noCommit: string[];
}

// Stores dotaconstants snapshots for patches that have none yet. A patch whose snapshot came from
// OpenDota while it was current is left alone.
export async function backfillConstants(
  deps: BackfillDeps,
  options: BackfillOptions,
): Promise<BackfillOutcome> {
  const patches = await deps.patches.listAll();
  const commits = await deps.history.allCommits('items', options.refreshHistory);
  const available = selectSnapshotCommits(patches, commits).reverse();
  const captured = new Set(
    patches.filter((p) => p.constantsCapturedAt !== null).map((p) => p.patchNumber),
  );
  const wanted = available.filter((commit) => !captured.has(commit.patchNumber));
  const chosen = [
    ...wanted.filter((commit) => options.include.includes(commit.patchNumber)),
    ...wanted
      .filter((commit) => !options.include.includes(commit.patchNumber))
      .slice(0, options.limit),
  ];

  const filled: SnapshotCommit[] = [];
  for (const commit of chosen) {
    const now = deps.now();
    for (const file of HISTORY_FILES) {
      const blobKey = await deps.history.fileAt(commit.sha, file);
      await deps.constants.save({
        patchNumber: commit.patchNumber,
        resource: file,
        blobKey,
        capturedAt: now,
        commit: { sha: commit.sha, committedAt: commit.committedAt },
      });
    }
    await deps.patches.markConstantsCaptured(commit.patchNumber, now);
    filled.push(commit);
  }
  const withCommit = new Set(available.map((commit) => commit.patchNumber));
  return {
    available,
    filled,
    noCommit: options.include.filter((patch) => !withCommit.has(patch)),
  };
}
