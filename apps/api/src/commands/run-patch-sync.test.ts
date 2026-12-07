import { describe, expect, it } from 'vitest';
import { NotFoundError } from '../http-client/index.ts';
import { toMatchRows } from '../matches/index.ts';
import { fixtureMatch, inMemoryWork, TEST_START, valveFixtureText } from '../test-support/index.ts';
import type { Patch } from '../valve/index.ts';
import {
  describeConstants,
  describeNotes,
  formatPatchSyncSummary,
  patchSyncExitCode,
  runPatchSync,
  type PatchSyncSummary,
} from './run-patch-sync.ts';

const RATE = { remainingMinute: 56, remainingDay: 2900 };
const LIST: Patch[] = [
  { patchNumber: '7.41', patchName: '7.41', releasedAt: new Date(1774335600 * 1000) },
  { patchNumber: '7.42', patchName: '7.42', releasedAt: new Date(1794988800 * 1000) },
  { patchNumber: '7.42a', patchName: '7.42a', releasedAt: new Date(1795507200 * 1000) },
];

function setup() {
  const work = inMemoryWork();
  const raw = valveFixtureText('patch-notes-7.42.json');
  work.valveApi.listPatches.mockResolvedValue(LIST);
  work.valveApi.getPatchNotesRaw.mockImplementation((version) =>
    version === '7.42'
      ? Promise.resolve({ raw, body: JSON.parse(raw) as unknown })
      : Promise.reject(new NotFoundError(`Valve has no patch notes for ${version}`)),
  );
  work.openDotaApi.getConstants.mockImplementation((resource) =>
    Promise.resolve({ constants: {}, raw: `{"${resource}":{}}`, rateLimit: RATE }),
  );
  const lines: string[] = [];
  const run = () =>
    runPatchSync({
      deps: work.deps,
      queue: work.queue,
      openDotaLog: work.openDota,
      valveLog: work.valve,
      sleep: work.sleep,
      log: (line) => lines.push(line),
    });
  return { work, lines, run };
}

describe('runPatchSync', () => {
  it('loads every patch, its notes and the snapshot on the first run', async () => {
    const { work, lines, run } = setup();
    const match = toMatchRows(fixtureMatch('match-parsed.json'), {
      rawBlobKey: 'opendota/matches/9124853730.json',
      fetchedAt: new Date(TEST_START),
      patchNumber: null,
    });
    await work.deps.matches.save(match.match, match.players);

    const summary = await run();

    expect(summary).toEqual({
      notesReloaded: 0,
      patchesKnown: 3,
      newPatches: ['7.41', '7.42', '7.42a'],
      notesQueued: 3,
      notesLoaded: 1,
      notesLoadedFromBlob: 0,
      noteRowsWritten: 25,
      patchesWithoutNotes: ['7.41', '7.42a'],
      notesFailed: [],
      notesStillMissing: [],
      currentPatch: '7.42a',
      constantsCapturedAt: new Date(TEST_START),
      constantsFetchedThisRun: ['heroes', 'items', 'abilities', 'hero_abilities', 'ability_ids'],
      constantsError: null,
      matchesBackfilled: 1,
      matchesWithoutPatch: 0,
      valveCalls: 4,
      openDotaCalls: 5,
      rateLimit: RATE,
      handled: 5,
      errors: 0,
      dropped: 0,
      elapsedSeconds: 2,
    });
    expect(lines).toEqual([
      'sync: 3 patches listed, 3 new, 3 notes requests queued, constants snapshot queued for 7.42a, 1 matches given a patch',
      'notes 7.42a: Valve has none',
      'constants 7.42a: stored heroes, items, abilities, hero_abilities, ability_ids',
      'notes 7.42: 25 rows',
      'notes 7.41: Valve has none',
    ]);
    expect(work.sleep.mock.calls).toEqual([[1000], [1000]]);
    expect((await work.deps.matches.get(9124853730))?.patchNumber).toBe('7.42a');
    expect(patchSyncExitCode(summary)).toBe(0);
  });

  it('fetches nothing on a second run', async () => {
    const { work, lines, run } = setup();
    await run();
    lines.length = 0;

    const summary = await run();

    expect(summary).toMatchObject({
      patchesKnown: 3,
      newPatches: [],
      notesQueued: 0,
      notesLoaded: 0,
      noteRowsWritten: 0,
      patchesWithoutNotes: ['7.41', '7.42a'],
      constantsFetchedThisRun: [],
      handled: 1,
    });
    expect(lines).toEqual([
      'sync: 3 patches listed, 0 new, 0 notes requests queued, no constants snapshot needed, 0 matches given a patch',
    ]);
    expect(work.valveApi.getPatchNotesRaw).toHaveBeenCalledTimes(3);
    expect(work.openDotaApi.getConstants).toHaveBeenCalledTimes(5);
  });

  it('reads the notes again from the stored blobs when asked to reload', async () => {
    const { work, lines, run } = setup();
    await run();
    lines.length = 0;

    const summary = await runPatchSync({
      deps: work.deps,
      queue: work.queue,
      openDotaLog: work.openDota,
      valveLog: work.valve,
      reloadNotes: true,
      sleep: work.sleep,
      log: (line) => lines.push(line),
    });

    expect(summary).toMatchObject({
      notesReloaded: 3,
      notesQueued: 3,
      notesLoaded: 1,
      notesLoadedFromBlob: 1,
      noteRowsWritten: 25,
      patchesWithoutNotes: ['7.41', '7.42a'],
    });
    expect(lines[0]).toBe('reload: 3 patches will have their notes read again');
    expect(work.valveApi.getPatchNotesRaw).toHaveBeenCalledTimes(5);
    expect(await work.deps.patches.listNotes('7.42')).toHaveLength(25);
  });

  it('exits with 1 when notes fail', async () => {
    const { work, run } = setup();
    work.valveApi.getPatchNotesRaw.mockResolvedValue({ raw: '{}', body: {} });

    const summary = await run();

    expect(summary.notesFailed).toHaveLength(3);
    expect(summary.notesStillMissing).toEqual(['7.41', '7.42', '7.42a']);
    expect(patchSyncExitCode(summary)).toBe(1);
  });
});

describe('describeNotes and describeConstants', () => {
  it('describe each outcome in a line', () => {
    expect(describeNotes({ action: 'loaded', patchNumber: '7.42', rows: 9, fromBlob: true })).toBe(
      'notes 7.42: 9 rows from the stored blob',
    );
    expect(
      describeNotes({ action: 'skipped', patchNumber: '7.42', reason: 'already_fetched' }),
    ).toBe('notes 7.42: nothing to do, already fetched');
    expect(describeNotes({ action: 'failed', patchNumber: '7.42', reason: 'bad' })).toBe(
      'notes 7.42 failed: bad',
    );
    expect(
      describeConstants({ action: 'skipped', patchNumber: '7.42', reason: 'not_latest' }),
    ).toBe('constants 7.42: nothing to do, not the current patch');
    expect(
      describeConstants({ action: 'failed', patchNumber: '7.42', resources: [], reason: 'gone' }),
    ).toBe('constants 7.42 failed: gone');
  });
});

describe('formatPatchSyncSummary', () => {
  it('prints one line per fact', () => {
    const summary: PatchSyncSummary = {
      notesReloaded: 0,
      patchesKnown: 120,
      newPatches: ['7.42a'],
      notesQueued: 1,
      notesLoaded: 1,
      notesLoadedFromBlob: 0,
      noteRowsWritten: 30,
      patchesWithoutNotes: ['7.08'],
      notesFailed: [{ patchNumber: '7.09', reason: 'bad' }],
      notesStillMissing: ['7.09'],
      currentPatch: '7.42a',
      constantsCapturedAt: null,
      constantsFetchedThisRun: [],
      constantsError: 'gone',
      matchesBackfilled: 2,
      matchesWithoutPatch: 1,
      valveCalls: 2,
      openDotaCalls: 1,
      rateLimit: null,
      handled: 3,
      errors: 0,
      dropped: 0,
      elapsedSeconds: 4,
    };

    expect(formatPatchSyncSummary(summary)).toBe(
      [
        'Patches known: 120',
        'New patches: 1',
        'Notes requests sent: 1',
        'Notes fetched this run: 1 (0 from stored blobs)',
        'Note rows written: 30',
        'Patches with no notes from Valve: 1 (7.08)',
        'Notes that failed: 7.09 (bad)',
        'Patches still without notes: 1 (7.09)',
        'Current patch: 7.42a',
        'Constants snapshot: not captured: gone',
        'Constants fetched this run: none',
        'Matches given a patch: 2, still without one: 1',
        'Valve calls: 2',
        'OpenDota calls: 1, left: unknown this minute, unknown today',
        'Messages handled: 3, errors: 0, dropped: 0',
        'Time: 4 s',
      ].join('\n'),
    );
    expect(patchSyncExitCode(summary)).toBe(1);
  });
});
