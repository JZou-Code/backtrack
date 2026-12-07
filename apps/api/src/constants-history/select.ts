export interface BuildCommit {
  sha: string;
  committedAt: Date;
  message: string;
}

export interface PatchWindow {
  patchNumber: string;
  releasedAt: Date;
}

export interface SnapshotCommit extends BuildCommit {
  patchNumber: string;
}

// The dotaconstants repository rebuilds its files from the game files now and then, not at every
// patch. A commit that changed build/items.json between a patch's release and the next patch's
// release holds that patch's values; the last such commit is taken. A patch with no such commit
// gets no snapshot: the last commit before the next release would hold an older patch's values,
// as was checked against the patch notes (docs/data-sources.md).
export function selectSnapshotCommits(
  patches: readonly PatchWindow[],
  commits: readonly BuildCommit[],
): SnapshotCommit[] {
  const ordered = [...patches].sort((a, b) => a.releasedAt.getTime() - b.releasedAt.getTime());
  const selected: SnapshotCommit[] = [];
  ordered.forEach((patch, index) => {
    const start = patch.releasedAt.getTime();
    const end = ordered[index + 1]?.releasedAt.getTime() ?? Number.POSITIVE_INFINITY;
    const inWindow = commits
      .filter((c) => c.committedAt.getTime() >= start && c.committedAt.getTime() < end)
      .sort((a, b) => a.committedAt.getTime() - b.committedAt.getTime());
    const last = inWindow.at(-1);
    if (last !== undefined) selected.push({ ...last, patchNumber: patch.patchNumber });
  });
  return selected;
}

// The snapshot a match uses: its own patch's, else the nearest later one, else the newest.
// patches must be in release order.
export function snapshotPatchFor(
  matchPatch: string | null,
  patches: readonly string[],
  captured: ReadonlySet<string>,
): string | null {
  const withSnapshot = patches.filter((patch) => captured.has(patch));
  if (matchPatch !== null) {
    const index = patches.indexOf(matchPatch);
    if (index >= 0) {
      const later = patches.slice(index).find((patch) => captured.has(patch));
      if (later !== undefined) return later;
    }
  }
  return withSnapshot.at(-1) ?? null;
}
