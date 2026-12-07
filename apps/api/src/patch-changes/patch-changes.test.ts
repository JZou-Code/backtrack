import { describe, expect, it } from 'vitest';
import { parseGameConstants } from '../metrics/index.ts';
import { TEST_CONSTANTS } from '../metrics/test-match.ts';
import {
  InMemoryPatchRepository,
  type PatchRecord,
  type StoredPatchNote,
} from '../patches/index.ts';
import type { PatchNoteRow } from '../valve/index.ts';
import { buildPatchChanges, buildPatchList, buildPatchPage, toNoteView } from './build.ts';
import { listPatches, lookupPatchChanges, readPatchPage } from './lookup.ts';
import { parsePatchNumber, patchesInForce, patchVersion } from './versions.ts';

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

function record(
  patchNumber: string,
  released: number,
  status: PatchRecord['notesStatus'] = 'loaded',
): PatchRecord {
  return {
    patchNumber,
    releasedAt: day(released),
    notesBlobKey: null,
    notesFetchedAt: status === null ? null : day(released),
    notesStatus: status,
    constantsCapturedAt: null,
  };
}

function row(
  patchNumber: string,
  entityType: PatchNoteRow['entityType'],
  entityId: number | null,
  note: string,
  fields: Partial<PatchNoteRow> = {},
): PatchNoteRow {
  return {
    patchNumber,
    entityType,
    entityId,
    entityName: null,
    abilityId: null,
    kind: entityType === 'hero' ? 'hero' : entityType === 'general' ? 'general' : 'item',
    ordinal: 1,
    indentLevel: 1,
    note,
    info: null,
    section: null,
    facet: null,
    ...fields,
  };
}

const stored = (id: number, r: PatchNoteRow): StoredPatchNote => ({ ...r, id });

const PATCHES = [
  record('7.40c', 1),
  record('7.41', 10),
  record('7.41a', 12),
  record('7.41b', 14),
  record('7.41c', 16),
  record('7.41d', 18),
  record('7.41e', 20),
  record('7.42', 30),
];

describe('patch numbers', () => {
  it.each([
    ['7.41', { version: '7.41', letter: '' }],
    ['7.41d', { version: '7.41', letter: 'd' }],
    ['7.08', { version: '7.08', letter: '' }],
  ])('reads %s', (text, parsed) => {
    expect(parsePatchNumber(text)).toEqual(parsed);
    expect(patchVersion(text)).toBe(parsed.version);
  });

  it.each(['', '7', '7.41dd', 'v7.41', '7.41 '])('refuses %j', (text) => {
    expect(parsePatchNumber(text)).toBeNull();
  });
});

describe('patchesInForce', () => {
  it('gives the patch and every earlier patch of its version back to the base, newest first', () => {
    expect(patchesInForce('7.41d', PATCHES).map((p) => p.patchNumber)).toEqual([
      '7.41d',
      '7.41c',
      '7.41b',
      '7.41a',
      '7.41',
    ]);
  });

  it('gives only the base patch for a base patch, and follows release order past a skipped letter', () => {
    expect(patchesInForce('7.41', PATCHES).map((p) => p.patchNumber)).toEqual(['7.41']);
    const skipped = [record('7.13', 1), record('7.13b', 2), record('7.14', 3)];
    expect(patchesInForce('7.13b', skipped).map((p) => p.patchNumber)).toEqual(['7.13b', '7.13']);
  });

  it('gives nothing for a patch it does not know', () => {
    expect(patchesInForce('7.99', PATCHES)).toEqual([]);
  });
});

describe('toNoteView', () => {
  it('names heroes and items from the constants and keeps everything a citation needs', () => {
    const view = toNoteView(
      stored(
        7,
        row('7.41d', 'hero', 7, 'Mana Cost decreased', {
          kind: 'ability',
          abilityId: 5023,
          section: 'Aftershock',
          facet: 'earthshaker_slugger',
          indentLevel: 2,
          info: 'a detail',
          ordinal: 3,
        }),
      ),
      TEST_CONSTANTS,
    );

    expect(view).toEqual({
      id: 7,
      patchNumber: '7.41d',
      entityType: 'hero',
      entityId: 7,
      entityName: 'Earthshaker',
      entityKey: null,
      kind: 'ability',
      abilityId: 5023,
      abilityName: null,
      section: 'Aftershock',
      facet: 'earthshaker_slugger',
      indentLevel: 2,
      note: 'Mana Cost decreased',
      info: 'a detail',
    });
    const named = {
      ...TEST_CONSTANTS,
      abilityNames: new Map([[5023, 'Aftershock']]),
    };
    expect(
      toNoteView(
        stored(7, row('7.41d', 'hero', 7, 'x', { kind: 'ability', abilityId: 5023 })),
        named,
      ).abilityName,
    ).toBe('Aftershock');
    expect(toNoteView(stored(8, row('7.41d', 'item', 1, 'x')), TEST_CONSTANTS)).toMatchObject({
      entityName: 'Blink Dagger',
      entityKey: 'blink',
    });
    expect(toNoteView(stored(9, row('7.41d', 'item', 999, 'x')), TEST_CONSTANTS)).toMatchObject({
      entityName: null,
      entityKey: null,
    });
    expect(
      toNoteView(
        stored(10, row('7.41d', 'general', null, 'x', { entityName: 'Map' })),
        TEST_CONSTANTS,
      ),
    ).toMatchObject({ entityName: 'Map' });
  });
});

describe('buildPatchChanges', () => {
  const input = { patchNumber: '7.41b', heroIds: [7, 1, 7], itemIds: [1] };
  const inForce = patchesInForce('7.41b', PATCHES);

  it('groups the notes by patch, newest first, with a count for each', () => {
    const notes = [stored(1, row('7.41', 'hero', 1, 'a')), stored(2, row('7.41b', 'item', 1, 'b'))];

    const changes = buildPatchChanges(input, inForce, notes, TEST_CONSTANTS, '7.40c');

    expect(changes).toMatchObject({
      patchNumber: '7.41b',
      version: '7.41',
      reason: null,
      heroIds: [1, 7],
      itemIds: [1],
    });
    expect(
      changes.patches.map((p) => [p.patchNumber, p.noteCount, p.notes.map((n) => n.id)]),
    ).toEqual([
      ['7.41b', 1, [2]],
      ['7.41a', 0, []],
      ['7.41', 1, [1]],
    ]);
  });

  it('says why there are no patches', () => {
    expect(
      buildPatchChanges({ ...input, patchNumber: null }, [], [], TEST_CONSTANTS, '7.08').reason,
    ).toBe('the match was played before 7.08, the oldest patch with notes');
    expect(
      buildPatchChanges({ ...input, patchNumber: '7.99' }, [], [], TEST_CONSTANTS, '7.08').reason,
    ).toBe('patch 7.99 is not in the patch list');
  });

  it('keeps a patch Valve has no notes for, with its status', () => {
    const changes = buildPatchChanges(
      { ...input, patchNumber: '7.23a' },
      [record('7.23a', 2), record('7.23', 1, 'not_found')],
      [],
      TEST_CONSTANTS,
      '7.08',
    );

    expect(changes.patches.map((p) => [p.patchNumber, p.notesStatus])).toEqual([
      ['7.23a', 'loaded'],
      ['7.23', 'not_found'],
    ]);
  });
});

describe('patch list and page', () => {
  it('lists every patch newest first with its version and note count', () => {
    const list = buildPatchList(
      [record('7.41', 10), record('7.41a', 12, null)],
      new Map([['7.41', 3]]),
    );

    expect(list).toEqual([
      {
        patchNumber: '7.41a',
        version: '7.41',
        releasedAt: day(12).toISOString(),
        notesStatus: null,
        noteCount: 0,
      },
      {
        patchNumber: '7.41',
        version: '7.41',
        releasedAt: day(10).toISOString(),
        notesStatus: 'loaded',
        noteCount: 3,
      },
    ]);
  });

  it('gives a patch page the images of the heroes and items its notes name', () => {
    const constants = parseGameConstants(
      '7.42a',
      {
        '7': {
          id: 7,
          name: 'npc_dota_hero_earthshaker',
          localized_name: 'Earthshaker',
          img: '/h/es.png',
          icon: '/i/es.png',
        },
      },
      { blink: { id: 1, dname: 'Blink Dagger', img: '/items/blink.png' } },
    );
    const page = buildPatchPage(
      record('7.41', 10),
      [stored(1, row('7.41', 'hero', 7, 'a')), stored(2, row('7.41', 'item', 1, 'b'))],
      constants,
    );

    expect(page.patch.noteCount).toBe(2);
    expect(page.images).toEqual({
      heroes: {
        '7': {
          portrait: 'https://cdn.cloudflare.steamstatic.com/h/es.png',
          icon: 'https://cdn.cloudflare.steamstatic.com/i/es.png',
        },
      },
      items: { blink: 'https://cdn.cloudflare.steamstatic.com/items/blink.png' },
    });
  });
});

describe('lookup through the repository', () => {
  async function repository() {
    const patches = new InMemoryPatchRepository(
      PATCHES.map((p) => ({ patchNumber: p.patchNumber, releasedAt: p.releasedAt })),
    );
    const now = day(40);
    await patches.recordNotes(
      '7.41',
      {
        status: 'loaded',
        blobKey: 'a',
        rows: [
          row('7.41', 'general', null, 'map'),
          row('7.41', 'hero', 1, 'h1'),
          row('7.41', 'hero', 2, 'h2'),
        ],
      },
      now,
    );
    await patches.recordNotes(
      '7.41a',
      {
        status: 'loaded',
        blobKey: 'b',
        rows: [row('7.41a', 'item', 1, 'blink'), row('7.41a', 'hero', 1, 'h1a')],
      },
      now,
    );
    await patches.recordNotes(
      '7.42',
      { status: 'loaded', blobKey: 'c', rows: [row('7.42', 'hero', 1, 'later')] },
      now,
    );
    return patches;
  }

  it('reads only the notes in force about the heroes and items asked for', async () => {
    const changes = await lookupPatchChanges(
      { patchNumber: '7.41a', heroIds: [1], itemIds: [1] },
      await repository(),
      TEST_CONSTANTS,
    );

    expect(changes.patches.map((p) => [p.patchNumber, p.notes.map((n) => n.note)])).toEqual([
      ['7.41a', ['blink', 'h1a']],
      ['7.41', ['h1']],
    ]);
  });

  it('lists the patches and reads one patch page', async () => {
    const patches = await repository();

    const list = await listPatches(patches);
    expect(list.patches.slice(0, 2).map((p) => [p.patchNumber, p.noteCount])).toEqual([
      ['7.42', 1],
      ['7.41e', 0],
    ]);
    expect(
      (await readPatchPage('7.41', patches, TEST_CONSTANTS))?.notes.map((n) => n.note),
    ).toEqual(['map', 'h1', 'h2']);
    expect(await readPatchPage('7.99', patches, TEST_CONSTANTS)).toBeNull();
  });
});
