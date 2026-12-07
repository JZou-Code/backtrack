import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { patchAt, type PatchRelease } from './patch-at.ts';
import { patchListSchema, toPatches } from './schema.ts';

async function fixturePatches() {
  const url = new URL('../../fixtures/valve/patch-list.json', import.meta.url);
  return toPatches(patchListSchema.parse(JSON.parse(await readFile(url, 'utf8'))));
}

const at = (iso: string) => new Date(iso);
const release = (patchNumber: string, iso: string): PatchRelease => ({
  patchNumber,
  releasedAt: at(iso),
});

describe('patchAt', () => {
  it('finds the patch a real match was played on', async () => {
    // Match 9124853730 started at unix 1796587320, after 7.42a.
    const patch = patchAt(new Date(1796587320 * 1000), await fixturePatches());

    expect(patch?.patchNumber).toBe('7.42a');
  });

  it('picks the letter patch once it is out', async () => {
    const patches = await fixturePatches();

    expect(patchAt(new Date(1774594800 * 1000 + 1000), patches)?.patchNumber).toBe('7.41a');
    expect(patchAt(new Date(1774594800 * 1000 - 1000), patches)?.patchNumber).toBe('7.41');
  });

  it('counts a game that starts exactly at a release as on the new patch', async () => {
    expect(patchAt(new Date(1794988800 * 1000), await fixturePatches())?.patchNumber).toBe('7.42');
  });

  it('returns null for a game before the first patch it knows', async () => {
    expect(patchAt(new Date(1774335600 * 1000 - 1), await fixturePatches())).toBeNull();
  });

  it('returns null for an empty list', () => {
    expect(patchAt(at('2026-12-07T00:00:00Z'), [])).toBeNull();
  });

  it('does not depend on the order of the list', async () => {
    const patches = await fixturePatches();
    const shuffled = [
      patches[3],
      patches[5],
      patches[0],
      patches[4],
      patches[2],
      patches[1],
    ].filter((patch) => patch !== undefined);

    expect(patchAt(new Date(1790000000 * 1000), shuffled)?.patchNumber).toBe('7.41f');
    expect(patchAt(new Date(1800000000 * 1000), shuffled)?.patchNumber).toBe('7.42a');
  });

  it('returns the item it was given, with its other fields', () => {
    const patches = [{ ...release('7.42', '2026-11-18T00:00:00Z'), notesBlobKey: 'k' }];

    expect(patchAt(at('2026-12-01T00:00:00Z'), patches)).toBe(patches[0]);
  });

  it('breaks a tie on release time by the higher patch number', () => {
    const patches = [
      release('7.42a', '2026-11-18T00:00:00Z'),
      release('7.42', '2026-11-18T00:00:00Z'),
      release('7.9', '2026-11-18T00:00:00Z'),
    ];

    expect(patchAt(at('2026-11-20T00:00:00Z'), patches)?.patchNumber).toBe('7.42a');
  });

  it('skips a patch with an invalid release date', () => {
    const patches = [release('7.41', '2026-03-24T00:00:00Z'), release('7.42', 'not a date')];

    expect(patchAt(at('2026-12-01T00:00:00Z'), patches)?.patchNumber).toBe('7.41');
  });

  it('refuses an invalid start time', () => {
    expect(() => patchAt(new Date('nope'), [])).toThrow(RangeError);
  });
});
