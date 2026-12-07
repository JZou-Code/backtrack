export interface PatchRelease {
  patchNumber: string;
  releasedAt: Date;
}

function comparePatchNumbers(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

// The patch a game started on: the latest one released at or before startTime.
export function patchAt<T extends PatchRelease>(startTime: Date, patches: readonly T[]): T | null {
  const start = startTime.getTime();
  if (Number.isNaN(start)) throw new RangeError('startTime is not a valid date');
  let current: T | null = null;
  for (const patch of patches) {
    const released = patch.releasedAt.getTime();
    if (Number.isNaN(released) || released > start) continue;
    if (
      current === null ||
      released > current.releasedAt.getTime() ||
      (released === current.releasedAt.getTime() &&
        comparePatchNumbers(patch.patchNumber, current.patchNumber) > 0)
    ) {
      current = patch;
    }
  }
  return current;
}
