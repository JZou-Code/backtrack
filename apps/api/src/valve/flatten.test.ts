import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { flattenPatchNotes, type PatchNoteRow } from './flatten.ts';
import { patchNotesSchema, type PatchNotes } from './schema.ts';

let rows: PatchNoteRow[] = [];

beforeAll(async () => {
  const url = new URL('../../fixtures/valve/patch-notes-7.42.json', import.meta.url);
  rows = flattenPatchNotes(patchNotesSchema.parse(JSON.parse(await readFile(url, 'utf8'))));
});

const pick = (row: PatchNoteRow) => ({
  entityId: row.entityId,
  entityName: row.entityName,
  abilityId: row.abilityId,
  kind: row.kind,
  ordinal: row.ordinal,
  note: row.note,
});

const ofType = (entityType: PatchNoteRow['entityType']) =>
  rows.filter((row) => row.entityType === entityType);

function document(extra: Partial<PatchNotes>): PatchNotes {
  return { patch_number: '7.42', patch_timestamp: 1794988800, ...extra };
}

describe('flattenPatchNotes on the 7.42 sample', () => {
  it('makes one row per note with text, all for the patch', () => {
    expect(rows).toHaveLength(25);
    expect(rows.every((row) => row.patchNumber === '7.42')).toBe(true);
  });

  it('leaves no markup and no empty notes', () => {
    for (const row of rows) {
      expect(row.note).not.toMatch(/<|>/);
      expect(row.note.trim()).not.toBe('');
    }
  });

  it('drops the <br> note and keeps the section title and subtitles', () => {
    expect(ofType('general').map(pick)).toEqual([
      {
        entityId: null,
        entityName: 'Global Mechanics',
        abilityId: null,
        kind: 'general',
        ordinal: 1,
        note: 'Hero Stats',
      },
      {
        entityId: null,
        entityName: 'Global Mechanics',
        abilityId: null,
        kind: 'general',
        ordinal: 2,
        note: 'Base hero Health increased from 120 to 200',
      },
      {
        entityId: null,
        entityName: 'Global Mechanics',
        abilityId: null,
        kind: 'general',
        ordinal: 3,
        note: 'Health gained per point of Strength decreased from 22 to 20',
      },
      {
        entityId: null,
        entityName: 'Global Mechanics',
        abilityId: null,
        kind: 'general',
        ordinal: 4,
        note: 'Magic Resistance gained per point of Intelligence increased from 0.1% to 0.125%',
      },
      {
        entityId: null,
        entityName: 'Global Mechanics',
        abilityId: null,
        kind: 'general',
        ordinal: 5,
        note: 'Gold and Experience',
      },
      {
        entityId: null,
        entityName: 'Global Mechanics',
        abilityId: null,
        kind: 'general',
        ordinal: 6,
        note: 'Passive gold per minute no longer scales over game time',
      },
      {
        entityId: null,
        entityName: 'Global Mechanics',
        abilityId: null,
        kind: 'general',
        ordinal: 7,
        note: 'Hero kill bounty rescaled',
      },
    ]);
  });

  it('keeps info, with <br> as a line break', () => {
    const bounty = ofType('general').find((row) => row.note === 'Hero kill bounty rescaled');

    expect(bounty?.info).toBe(
      'OLD: 125 + (8 * VictimLevel) + KillstreakFactor\nNEW: 100 + (10 * VictimLevel) + KillstreakFactor',
    );
    expect(ofType('general')[1]?.info).toBeNull();
  });

  it('keeps the indent level', () => {
    expect(ofType('item').map((row) => row.indentLevel)).toEqual([2, 2, 1]);
  });

  it('numbers the notes of a hero in one run: hero, abilities, talents', () => {
    expect(
      ofType('hero')
        .filter((row) => row.entityId === 2)
        .map(pick),
    ).toEqual([
      {
        entityId: 2,
        entityName: null,
        abilityId: null,
        kind: 'hero',
        ordinal: 1,
        note: 'Agility gain decreased from 1.7 to 1.5',
      },
      {
        entityId: 2,
        entityName: null,
        abilityId: 5008,
        kind: 'ability',
        ordinal: 2,
        note: 'Movement Slow decreased from 18/22/26/30% to 16/19/22/25%',
      },
      {
        entityId: 2,
        entityName: null,
        abilityId: 5009,
        kind: 'ability',
        ordinal: 3,
        note: 'Attacks that miss Axe (due to evasion, blindness, or uphill disadvantage) now count towards the Counter Helix counter',
      },
      {
        entityId: 2,
        entityName: null,
        abilityId: 5009,
        kind: 'ability',
        ordinal: 4,
        note: "Aghanim's Scepter Debuff Duration increased from 6s to 7s",
      },
      {
        entityId: 2,
        entityName: null,
        abilityId: null,
        kind: 'talent',
        ordinal: 5,
        note: "Level 25 Talent Berserker's Call AoE decreased from +85 to +70",
      },
    ]);
  });

  it('starts the count again for the next hero', () => {
    const hero1 = ofType('hero').filter((row) => row.entityId === 1);

    expect(hero1.map((row) => [row.kind, row.ordinal])).toEqual([
      ['talent', 1],
      ['talent', 2],
    ]);
  });

  it('keys an item by its ability id and makes no row for a heading with no notes', () => {
    expect(
      ofType('item').map((row) => [
        row.entityId,
        row.entityName,
        row.abilityId,
        row.kind,
        row.ordinal,
      ]),
    ).toEqual([
      [1951, null, null, 'item', 1],
      [1951, null, null, 'item', 2],
      [1123, null, null, 'item', 1],
    ]);
  });

  it('files a general neutral item note under its title, with no id', () => {
    expect(
      ofType('neutral_item').map((row) => [row.entityId, row.entityName, row.kind, row.ordinal]),
    ).toEqual([
      [null, 'Global Changes', 'general', 1],
      [null, 'Global Changes', 'general', 2],
      [1593, null, 'item', 1],
      [1593, null, 'item', 2],
    ]);
  });

  it('strips font tags from a note', () => {
    expect(ofType('neutral_item')[3]?.note).toBe('Damage penalty changed from 35/70 to 70');
  });

  it('names a neutral creep by its localized name', () => {
    expect(ofType('neutral_creep').map((row) => [row.entityName, row.kind, row.ordinal])).toEqual([
      ['Kobold', 'creep', 1],
      ['Kobold', 'creep', 2],
      ['Kobold', 'creep', 3],
      ['Kobold', 'creep', 4],
    ]);
  });
});

describe('flattenPatchNotes edge cases', () => {
  const note = (text: string) => ({ indent_level: 1, note: text });

  it('returns nothing for a document with no notes', () => {
    expect(flattenPatchNotes(document({}))).toEqual([]);
  });

  it('numbers the notes left after markup is dropped with no gaps', () => {
    const result = flattenPatchNotes(
      document({
        heroes: [{ hero_id: 7, hero_notes: [note('<br>'), note('a'), note('<br>'), note('b')] }],
      }),
    );

    expect(result.map((row) => [row.note, row.ordinal])).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
  });

  it('gives a general section without a title a null name', () => {
    const [row] = flattenPatchNotes(document({ general_notes: [{ generic: [note('x')] }] }));

    expect(row?.entityName).toBeNull();
  });

  it('numbers two general sections separately', () => {
    const result = flattenPatchNotes(
      document({
        general_notes: [
          { title: 'A', generic: [note('a1'), note('a2')] },
          { title: 'B', generic: [note('b1')] },
        ],
      }),
    );

    expect(result.map((row) => [row.entityName, row.ordinal])).toEqual([
      ['A', 1],
      ['A', 2],
      ['B', 1],
    ]);
  });

  it('treats an item with ability id -1 as a general note even without the flag', () => {
    const [row] = flattenPatchNotes(
      document({
        items: [{ ability_id: -1, title: '<b>Upgrades</b>', ability_notes: [note('x')] }],
      }),
    );

    expect(row).toMatchObject({ entityId: null, entityName: 'Upgrades', kind: 'general' });
  });

  it('names a creep by its internal name when the localized name is missing', () => {
    const [row] = flattenPatchNotes(
      document({
        neutral_creeps: [{ name: 'npc_dota_neutral_ghost', neutral_creep_notes: [note('x')] }],
      }),
    );

    expect(row).toMatchObject({ entityName: 'npc_dota_neutral_ghost', kind: 'creep' });
  });

  it('marks the general creep entry as a general note', () => {
    const [row] = flattenPatchNotes(
      document({
        neutral_creeps: [
          {
            name: '#DOTA_Patch_7_42_General_changes_Title',
            localized_name: 'General changes',
            is_general_note: true,
            neutral_creep_notes: [note('Gold bounty no longer increases by 1 per cycle')],
          },
        ],
      }),
    );

    expect(row).toMatchObject({
      entityType: 'neutral_creep',
      entityName: 'General changes',
      kind: 'general',
    });
  });

  it('turns an info that is only markup into null', () => {
    const [row] = flattenPatchNotes(
      document({
        heroes: [{ hero_id: 1, hero_notes: [{ indent_level: 1, note: 'x', info: '<br>' }] }],
      }),
    );

    expect(row?.info).toBeNull();
  });
});

describe('flattenPatchNotes on hero subsections (7.36 sample)', () => {
  it('keeps the innate ability and facet notes, with their section and facet', async () => {
    const url = new URL('../../fixtures/valve/patch-notes-7.36-facets.json', import.meta.url);
    const result = flattenPatchNotes(
      patchNotesSchema.parse(JSON.parse(await readFile(url, 'utf8'))),
    );

    expect(
      result.map((row) => [row.ordinal, row.kind, row.abilityId, row.section, row.facet]),
    ).toEqual([
      [1, 'ability', 5003, 'Innate Ability', null],
      [2, 'ability', 5003, 'Innate Ability', null],
      [3, 'ability', 7314, "Magebane's Mirror", 'antimage_magebanes_mirror'],
      [4, 'ability', 7314, "Magebane's Mirror", 'antimage_magebanes_mirror'],
      [5, 'hero', null, 'Mana Thirst', 'antimage_mana_thirst'],
      [6, 'ability', 5004, null, null],
      [7, 'talent', null, null, null],
    ]);
    expect(result.every((row) => row.entityType === 'hero' && row.entityId === 1)).toBe(true);
    expect(result[4]?.note).toMatch(/^Grants bonus attack damage/);
  });

  it('reads talent notes inside a subsection', () => {
    const [row] = flattenPatchNotes(
      document({
        heroes: [
          {
            hero_id: 9,
            subsections: [
              {
                title: 'Solar Flare',
                style: 'hero_facet',
                facet: 'mirana_sunlight',
                talent_notes: [{ indent_level: 1, note: 'Level 15 Talent changed' }],
              },
            ],
          },
        ],
      }),
    );

    expect(row).toMatchObject({
      kind: 'talent',
      section: 'Solar Flare',
      facet: 'mirana_sunlight',
      note: 'Level 15 Talent changed',
    });
  });

  it('gives notes outside a subsection no section and no facet', () => {
    expect(rows.every((row) => row.section === null && row.facet === null)).toBe(true);
  });
});
