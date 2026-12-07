import type { PatchNoteView, PatchSummary } from '@dota-postgame/shared';
import { describe, expect, it } from 'vitest';
import { CHANGES, PATCH_741D } from '../match/fixtures/index.ts';
import {
  blockLabel,
  groupByEntity,
  noNotesReason,
  noteBlocks,
  patchRange,
  versionGroups,
} from './notes.ts';

let nextId = 1;
function note(fields: Partial<PatchNoteView>): PatchNoteView {
  return {
    id: nextId++,
    patchNumber: '7.41',
    entityType: 'hero',
    entityId: 1,
    entityName: 'Anti-Mage',
    entityKey: null,
    kind: 'hero',
    abilityId: null,
    abilityName: null,
    section: null,
    facet: null,
    indentLevel: 1,
    note: 'n',
    info: null,
    ...fields,
  };
}

describe('groupByEntity', () => {
  it('keeps consecutive notes about one entity together, in order', () => {
    const groups = groupByEntity(PATCH_741D.notes);

    expect(groups.map((group) => group.entityType).slice(0, 2)).toEqual(['general', 'hero']);
    expect(groups.reduce((sum, group) => sum + group.notes.length, 0)).toBe(
      PATCH_741D.notes.length,
    );
    expect(new Set(groups.map((group) => group.key)).size).toBe(groups.length);
  });
});

describe("blocks of a hero's notes", () => {
  it('labels subsections, facets, abilities and talents, and leaves base notes unlabelled', () => {
    expect(blockLabel(note({}))).toBeNull();
    expect(blockLabel(note({ kind: 'talent' }))).toBe('Talents');
    expect(blockLabel(note({ kind: 'ability', abilityId: 5004 }))).toBe('Ability');
    expect(blockLabel(note({ section: 'Innate Ability' }))).toBe('Innate Ability');
    expect(blockLabel(note({ section: 'Mana Thirst', facet: 'antimage_mana_thirst' }))).toBe(
      'Facet: Mana Thirst',
    );
  });

  it('starts a new block for each ability and keeps a note under its ability', () => {
    const blocks = noteBlocks([
      note({ note: 'agility' }),
      note({ kind: 'ability', abilityId: 5003, note: 'a' }),
      note({ kind: 'ability', abilityId: 5003, indentLevel: 2, note: 'a2' }),
      note({ kind: 'ability', abilityId: 5004, note: 'b' }),
      note({ kind: 'talent', note: 't' }),
    ]);

    expect(blocks.map((block) => [block.label, block.notes.map((n) => n.note)])).toEqual([
      [null, ['agility']],
      ['Ability', ['a', 'a2']],
      ['Ability', ['b']],
      ['Talents', ['t']],
    ]);
  });
});

describe('patches', () => {
  const summary = (patchNumber: string, version: string): PatchSummary => ({
    patchNumber,
    version,
    releasedAt: '2026-01-01T00:00:00.000Z',
    notesStatus: 'loaded',
    noteCount: 1,
  });

  it('names the range of patches in force', () => {
    expect(patchRange(CHANGES)).toBe('7.41 to 7.41d');
    expect(patchRange({ patches: CHANGES.patches.slice(-1) })).toBe('7.41');
    expect(patchRange({ patches: [] })).toBe('');
  });

  it('groups patches by version in the order given', () => {
    const groups = versionGroups([
      summary('7.42a', '7.42'),
      summary('7.42', '7.42'),
      summary('7.41f', '7.41'),
    ]);

    expect(groups.map((group) => [group.version, group.patches.map((p) => p.patchNumber)])).toEqual(
      [
        ['7.42', ['7.42a', '7.42']],
        ['7.41', ['7.41f']],
      ],
    );
  });

  it('says why a patch has no notes', () => {
    expect(noNotesReason({ patchNumber: '7.23', notesStatus: 'not_found' })).toMatch(
      /^Valve published 7\.23 as a separate page/,
    );
    expect(noNotesReason({ patchNumber: '7.43', notesStatus: null })).toBe(
      'The notes of 7.43 have not been loaded yet.',
    );
  });
});
