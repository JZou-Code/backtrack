import { describe, expect, it } from 'vitest';
import type { WorkMessage } from '../app/index.ts';
import { InMemoryMatchRepository } from '../matches/index.ts';
import { InMemoryConstantsSnapshotRepository, InMemoryPatchRepository } from '../patches/index.ts';
import { CONSTANTS_RESOURCES } from '../opendota/index.ts';
import { InMemoryQueue } from '../queue/index.ts';
import { fixtureMatch, TEST_START } from '../test-support/index.ts';
import { toMatchRows } from '../matches/index.ts';
import type { Patch } from '../valve/index.ts';
import { notesBatchSize, syncPatches, type SyncPatchesDeps } from './sync-patches.ts';

const day = (iso: string) => new Date(`${iso}T08:00:00Z`);
const patch = (patchNumber: string, iso: string): Patch => ({
  patchNumber,
  patchName: patchNumber,
  releasedAt: day(iso),
});

const LIST: Patch[] = [
  patch('7.08', '2018-02-01'),
  patch('7.41', '2026-03-24'),
  patch('7.41a', '2026-03-27'),
  patch('7.42', '2026-11-18'),
];

function setup(options: { list?: Patch[]; spacing?: number } = {}) {
  let list = options.list ?? LIST;
  let time = TEST_START;
  const now = () => new Date(time);
  const queue = new InMemoryQueue<WorkMessage>({ now });
  const patches = new InMemoryPatchRepository();
  const constants = new InMemoryConstantsSnapshotRepository(patches);
  const matches = new InMemoryMatchRepository();
  let listCalls = 0;
  const deps: SyncPatchesDeps = {
    valve: {
      listPatches: () => {
        listCalls += 1;
        return Promise.resolve(list);
      },
    },
    patches,
    constants,
    matches,
    queue,
    now,
    notesSpacingSeconds: options.spacing ?? 1,
  };
  // Every message with the second it becomes due, oldest first.
  const drain = async () => {
    const sent: { at: number; message: WorkMessage }[] = [];
    for (;;) {
      const due = queue.nextVisibleAt();
      if (due === null) return sent;
      time = Math.max(time, due.getTime());
      const [received] = await queue.receive();
      if (received === undefined) continue;
      sent.push({ at: (due.getTime() - TEST_START) / 1000, message: received.message });
      await queue.ack(received.receipt);
    }
  };
  return {
    deps,
    queue,
    patches,
    constants,
    matches,
    drain,
    run: () => syncPatches({ type: 'sync_patches' }, deps),
    setList(next: Patch[]) {
      list = next;
    },
    listCalls: () => listCalls,
  };
}

async function saveMatch(
  matches: InMemoryMatchRepository,
  matchId: number,
  startTime: string,
  patchNumber: string | null = null,
) {
  const rows = toMatchRows(fixtureMatch('match-parsed.json'), {
    rawBlobKey: `opendota/matches/${matchId}.json`,
    fetchedAt: new Date(TEST_START),
    patchNumber,
  });
  await matches.save({ ...rows.match, matchId, startTime: new Date(startTime) }, []);
}

describe('syncPatches on an empty table', () => {
  it('inserts every patch and asks for the notes of each, newest first, one a second', async () => {
    const h = setup();

    const outcome = await h.run();

    expect(outcome).toEqual({
      listed: 4,
      newPatches: ['7.08', '7.41', '7.41a', '7.42'],
      notesQueued: ['7.42', '7.41a', '7.41', '7.08'],
      notesHeldBack: 0,
      followUpQueued: false,
      currentPatch: '7.42',
      constantsQueued: '7.42',
      matchesBackfilled: 0,
      matchesWithoutPatch: 0,
    });
    expect(await h.patches.list()).toEqual(
      LIST.map((p) => ({ patchNumber: p.patchNumber, releasedAt: p.releasedAt })),
    );
    expect(await h.drain()).toEqual([
      { at: 0, message: { type: 'fetch_patch_notes', patchNumber: '7.42' } },
      { at: 0, message: { type: 'capture_constants', patchNumber: '7.42' } },
      { at: 1, message: { type: 'fetch_patch_notes', patchNumber: '7.41a' } },
      { at: 2, message: { type: 'fetch_patch_notes', patchNumber: '7.41' } },
      { at: 3, message: { type: 'fetch_patch_notes', patchNumber: '7.08' } },
    ]);
  });

  it('spaces the requests by the configured number of seconds', async () => {
    const h = setup({ spacing: 5 });

    await h.run();

    const fetches = (await h.drain()).filter((m) => m.message.type === 'fetch_patch_notes');
    expect(fetches.map((m) => m.at)).toEqual([0, 5, 10, 15]);
  });
});

describe('syncPatches on later runs', () => {
  async function loadAll(h: ReturnType<typeof setup>) {
    await h.run();
    await h.drain();
    for (const p of await h.patches.listAll()) {
      await h.patches.recordNotes(
        p.patchNumber,
        { status: 'not_found', blobKey: null },
        new Date(TEST_START),
      );
    }
    for (const resource of CONSTANTS_RESOURCES) {
      await h.constants.save({
        patchNumber: '7.42',
        resource,
        blobKey: `opendota/constants/7.42/${resource}.json`,
        capturedAt: new Date(TEST_START),
      });
    }
    await h.patches.markConstantsCaptured('7.42', new Date(TEST_START));
  }

  it('queues a snapshot again when a resource was added to the list since', async () => {
    const h = setup();
    await loadAll(h);
    // As if ability_ids had not been in the list when 7.42 was captured.
    const { constants } = h;
    const kept = (await constants.list('7.42')).filter((s) => s.resource !== 'ability_ids');
    const fresh = new InMemoryConstantsSnapshotRepository(h.patches);
    for (const snapshot of kept) await fresh.save(snapshot);
    h.deps.constants = fresh;

    expect(await h.run()).toMatchObject({ constantsQueued: '7.42' });
  });

  it('sends nothing when nothing is new', async () => {
    const h = setup();
    await loadAll(h);

    const outcome = await h.run();

    expect(outcome).toMatchObject({
      listed: 4,
      newPatches: [],
      notesQueued: [],
      constantsQueued: null,
      currentPatch: '7.42',
    });
    expect(h.queue.size).toBe(0);
  });

  it('fetches only a new letter patch, and takes the snapshot for it', async () => {
    const h = setup();
    await loadAll(h);
    h.setList([...LIST, patch('7.42a', '2026-11-24')]);

    const outcome = await h.run();

    expect(outcome).toMatchObject({
      newPatches: ['7.42a'],
      notesQueued: ['7.42a'],
      currentPatch: '7.42a',
      constantsQueued: '7.42a',
    });
    expect((await h.drain()).map((m) => m.message)).toEqual([
      { type: 'fetch_patch_notes', patchNumber: '7.42a' },
      { type: 'capture_constants', patchNumber: '7.42a' },
    ]);
  });

  it('asks again for notes that are still not fetched', async () => {
    const h = setup();
    await h.run();
    await h.drain();
    await h.patches.recordNotes(
      '7.42',
      { status: 'not_found', blobKey: null },
      new Date(TEST_START),
    );

    const outcome = await h.run();

    expect(outcome.notesQueued).toEqual(['7.41a', '7.41', '7.08']);
    expect(outcome.constantsQueued).toBe('7.42');
  });

  it('does not take a snapshot for a patch released after now', async () => {
    const h = setup({ list: [...LIST, patch('7.43', '2027-06-01')] });

    const outcome = await h.run();

    expect(outcome.currentPatch).toBe('7.42');
    expect(outcome.constantsQueued).toBe('7.42');
  });
});

describe('syncPatches with more patches than one batch', () => {
  it('fits the batch under the 900 second cap and leaves room for the follow-up', () => {
    expect(notesBatchSize(1)).toBe(900);
    expect(notesBatchSize(5)).toBe(180);
    expect(notesBatchSize(60)).toBe(15);
    expect(notesBatchSize(900)).toBe(1);
  });

  it('holds the rest back and sends one follow-up sync at the cap, dropping none', async () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      patch(`6.${String(i + 10)}`, `2016-01-${String(i + 1).padStart(2, '0')}`),
    );
    const h = setup({ list: many, spacing: 60 });

    const first = await h.run();
    const sent = await h.drain();

    expect(first.notesQueued).toHaveLength(15);
    expect(first.notesHeldBack).toBe(5);
    expect(first.followUpQueued).toBe(true);
    const fetches = sent.filter((m) => m.message.type === 'fetch_patch_notes');
    expect(Math.max(...fetches.map((m) => m.at))).toBe(840);
    expect(sent.filter((m) => m.message.type === 'sync_patches')).toEqual([
      { at: 900, message: { type: 'sync_patches' } },
    ]);

    for (const n of first.notesQueued) {
      await h.patches.recordNotes(n, { status: 'not_found', blobKey: null }, new Date(TEST_START));
    }
    const second = await h.run();

    expect(second.notesQueued).toEqual(['6.14', '6.13', '6.12', '6.11', '6.10']);
    expect(second.followUpQueued).toBe(false);
    expect(new Set([...first.notesQueued, ...second.notesQueued]).size).toBe(20);
  });
});

describe('syncPatches backfill', () => {
  it('gives each match the patch it started on, letter patches included', async () => {
    const h = setup();
    await saveMatch(h.matches, 1, '2026-03-25T00:00:00Z');
    await saveMatch(h.matches, 2, '2026-03-28T00:00:00Z');
    await saveMatch(h.matches, 3, '2026-12-06T20:02:00Z');
    await saveMatch(h.matches, 4, '2026-11-18T08:00:00Z');

    const outcome = await h.run();

    expect(outcome.matchesBackfilled).toBe(4);
    expect(outcome.matchesWithoutPatch).toBe(0);
    expect((await h.matches.get(1))?.patchNumber).toBe('7.41');
    expect((await h.matches.get(2))?.patchNumber).toBe('7.41a');
    expect((await h.matches.get(3))?.patchNumber).toBe('7.42');
    expect((await h.matches.get(4))?.patchNumber).toBe('7.42');
  });

  it('leaves a match older than the first patch without one', async () => {
    const h = setup();
    await saveMatch(h.matches, 5, '2014-12-31T12:00:00Z');

    const outcome = await h.run();

    expect(outcome.matchesBackfilled).toBe(0);
    expect(outcome.matchesWithoutPatch).toBe(1);
    expect((await h.matches.get(5))?.patchNumber).toBeNull();
  });

  it('does not touch a match that already has a patch', async () => {
    const h = setup();
    await saveMatch(h.matches, 6, '2026-12-06T20:02:00Z', '7.41');

    expect((await h.run()).matchesBackfilled).toBe(0);
    expect((await h.matches.get(6))?.patchNumber).toBe('7.41');
  });
});

describe('syncPatches errors', () => {
  it('lets a failure to list the patches throw, so the queue tries again', async () => {
    const h = setup();
    h.deps.valve.listPatches = () => Promise.reject(new Error('Valve answered HTTP 503'));

    await expect(h.run()).rejects.toThrow('Valve answered HTTP 503');
    expect(await h.patches.list()).toEqual([]);
    expect(h.queue.size).toBe(0);
  });
});
