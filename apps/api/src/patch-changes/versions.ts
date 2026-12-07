// A patch number is a version and an optional letter: 7.41 is the base patch of version 7.41,
// and 7.41a to 7.41f are the letter patches that follow it. Checked on 2026-12-08 against all
// 120 stored patches: every number has this form, and every letter patch was released after its
// base, in letter order. Some series skip a letter (7.13 is followed by 7.13b).
const PATCH_NUMBER = /^(\d+\.\d+)([a-z]?)$/;

export interface PatchName {
  // 7.41 for 7.41 and 7.41d.
  version: string;
  // '' for a base patch, 'd' for 7.41d.
  letter: string;
}

export function parsePatchNumber(patchNumber: string): PatchName | null {
  const match = PATCH_NUMBER.exec(patchNumber);
  if (match === null) return null;
  return { version: match[1] ?? '', letter: match[2] ?? '' };
}

export function patchVersion(patchNumber: string): string | null {
  return parsePatchNumber(patchNumber)?.version ?? null;
}

interface Released {
  patchNumber: string;
  releasedAt: Date;
}

// The patches in force for a match played on patchNumber: that patch and every patch of the same
// version released before it, back to and including the base patch. Newest first. Release time
// decides the order, so a skipped letter does not matter. Empty when the patch is unknown.
export function patchesInForce<T extends Released>(
  patchNumber: string,
  patches: readonly T[],
): T[] {
  const own = patches.find((patch) => patch.patchNumber === patchNumber);
  const version = patchVersion(patchNumber);
  if (own === undefined || version === null) return [];
  return patches
    .filter(
      (patch) =>
        patchVersion(patch.patchNumber) === version &&
        patch.releasedAt.getTime() <= own.releasedAt.getTime(),
    )
    .sort((a, b) => b.releasedAt.getTime() - a.releasedAt.getTime());
}
