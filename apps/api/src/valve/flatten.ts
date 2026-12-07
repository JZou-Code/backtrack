import type { HeroSubsection, PatchNote, PatchNotes, PatchNotesItem } from './schema.ts';
import { toPlainText } from './text.ts';

export const ENTITY_TYPES = ['general', 'hero', 'item', 'neutral_item', 'neutral_creep'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const NOTE_KINDS = ['hero', 'ability', 'talent', 'item', 'general', 'creep'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

// One row of the patch_notes table.
export interface PatchNoteRow {
  patchNumber: string;
  entityType: EntityType;
  // hero_id for a hero, the item's ability_id for an item, null otherwise.
  entityId: number | null;
  // The section title of a general note, or a neutral creep's name. null for heroes and items.
  entityName: string | null;
  abilityId: number | null;
  kind: NoteKind;
  // Starts at 1 for each entity and follows the order of the patch notes.
  ordinal: number;
  indentLevel: number;
  note: string;
  info: string | null;
  // The hero subsection the note sits under, such as a facet name or Innate Ability.
  section: string | null;
  // Valve's facet key when that subsection is a facet.
  facet: string | null;
}

interface Entity {
  entityType: EntityType;
  entityId: number | null;
  entityName: string | null;
}

interface Group {
  kind: NoteKind;
  abilityId: number | null;
  notes: readonly PatchNote[] | null | undefined;
  section?: string | null;
  facet?: string | null;
}

function textOrNull(html: string | null | undefined): string | null {
  if (html === null || html === undefined) return null;
  const text = toPlainText(html);
  return text === '' ? null : text;
}

function itemEntity(entityType: 'item' | 'neutral_item', item: PatchNotesItem): Entity {
  const general = item.is_general_note === true || item.ability_id <= 0;
  return general
    ? { entityType, entityId: null, entityName: textOrNull(item.title) }
    : { entityType, entityId: item.ability_id, entityName: null };
}

function itemGroup(item: PatchNotesItem): Group {
  const general = item.is_general_note === true || item.ability_id <= 0;
  return { kind: general ? 'general' : 'item', abilityId: null, notes: item.ability_notes };
}

function subsectionGroups(subsection: HeroSubsection): Group[] {
  const place = { section: textOrNull(subsection.title), facet: subsection.facet ?? null };
  return [
    { kind: 'hero', abilityId: null, notes: subsection.general_notes, ...place },
    ...(subsection.abilities ?? []).map((ability) => ({
      kind: 'ability' as const,
      abilityId: ability.ability_id,
      notes: ability.ability_notes,
      ...place,
    })),
    { kind: 'talent', abilityId: null, notes: subsection.talent_notes, ...place },
  ];
}

export function flattenPatchNotes(notes: PatchNotes): PatchNoteRow[] {
  const rows: PatchNoteRow[] = [];
  const counters = new Map<string, number>();

  const add = (entity: Entity, groups: readonly Group[]) => {
    const key = `${entity.entityType}|${entity.entityId}|${entity.entityName}`;
    for (const group of groups) {
      for (const note of group.notes ?? []) {
        const text = toPlainText(note.note);
        if (text === '') continue;
        const ordinal = (counters.get(key) ?? 0) + 1;
        counters.set(key, ordinal);
        rows.push({
          patchNumber: notes.patch_number,
          ...entity,
          abilityId: group.abilityId,
          kind: group.kind,
          ordinal,
          indentLevel: note.indent_level,
          note: text,
          info: textOrNull(note.info),
          section: group.section ?? null,
          facet: group.facet ?? null,
        });
      }
    }
  };

  for (const section of notes.general_notes ?? []) {
    add({ entityType: 'general', entityId: null, entityName: textOrNull(section.title) }, [
      { kind: 'general', abilityId: null, notes: section.generic },
    ]);
  }

  for (const hero of notes.heroes ?? []) {
    add({ entityType: 'hero', entityId: hero.hero_id, entityName: null }, [
      { kind: 'hero', abilityId: null, notes: hero.hero_notes },
      ...(hero.subsections ?? []).flatMap(subsectionGroups),
      ...(hero.abilities ?? []).map((ability) => ({
        kind: 'ability' as const,
        abilityId: ability.ability_id,
        notes: ability.ability_notes,
      })),
      { kind: 'talent', abilityId: null, notes: hero.talent_notes },
    ]);
  }

  for (const item of notes.items ?? []) add(itemEntity('item', item), [itemGroup(item)]);
  for (const item of notes.neutral_items ?? []) {
    add(itemEntity('neutral_item', item), [itemGroup(item)]);
  }

  for (const creep of notes.neutral_creeps ?? []) {
    add(
      {
        entityType: 'neutral_creep',
        entityId: null,
        entityName: textOrNull(creep.localized_name) ?? creep.name,
      },
      [
        {
          kind: creep.is_general_note === true ? 'general' : 'creep',
          abilityId: null,
          notes: creep.neutral_creep_notes,
        },
      ],
    );
  }

  return rows;
}
