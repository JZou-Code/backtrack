import { z } from 'zod';

const int = () => z.number().int();

const noteSchema = z.looseObject({
  indent_level: int(),
  // Can be markup only, such as <br> or a <span class="Subtitle"> heading.
  note: z.string(),
  info: z.string().nullish(),
  hide_dot: z.boolean().nullish(),
  icon: z.string().nullish(),
  aghanims: z.string().nullish(),
});

const notesSchema = z.array(noteSchema);

const itemSchema = z.looseObject({
  // -1 on a general note that heads a group of items.
  ability_id: int(),
  title: z.string().nullish(),
  is_general_note: z.boolean().nullish(),
  postfix_lines: z.number().nullish(),
  ability_notes: notesSchema.nullish(),
});

const abilitiesSchema = z.array(
  z.looseObject({ ability_id: int(), ability_notes: notesSchema.nullish() }),
);

// From 7.36 a hero's facets and innate ability come as subsections, each with its own notes.
const heroSubsectionSchema = z.looseObject({
  title: z.string().nullish(),
  style: z.string().nullish(),
  // Valve's key for the facet, such as antimage_mana_thirst. null for the innate ability.
  facet: z.string().nullish(),
  general_notes: notesSchema.nullish(),
  abilities: abilitiesSchema.nullish(),
  talent_notes: notesSchema.nullish(),
});

export const patchNotesSchema = z.looseObject({
  patch_number: z.string().min(1),
  patch_name: z.string().nullish(),
  patch_timestamp: int(),
  success: z.boolean().nullish(),
  general_notes: z
    .array(z.looseObject({ title: z.string().nullish(), generic: notesSchema.nullish() }))
    .nullish(),
  heroes: z
    .array(
      z.looseObject({
        hero_id: int(),
        hero_notes: notesSchema.nullish(),
        subsections: z.array(heroSubsectionSchema).nullish(),
        talent_notes: notesSchema.nullish(),
        abilities: abilitiesSchema.nullish(),
      }),
    )
    .nullish(),
  items: z.array(itemSchema).nullish(),
  neutral_items: z.array(itemSchema).nullish(),
  neutral_creeps: z
    .array(
      z.looseObject({
        name: z.string(),
        localized_name: z.string().nullish(),
        is_general_note: z.boolean().nullish(),
        neutral_creep_notes: notesSchema.nullish(),
      }),
    )
    .nullish(),
});

export type PatchNotes = z.output<typeof patchNotesSchema>;
export type PatchNote = z.output<typeof noteSchema>;
export type PatchNotesItem = z.output<typeof itemSchema>;
export type HeroSubsection = z.output<typeof heroSubsectionSchema>;

export interface Patch {
  patchNumber: string;
  patchName: string;
  releasedAt: Date;
}

export const patchListSchema = z.looseObject({
  patches: z.array(
    z.looseObject({
      patch_number: z.string().min(1),
      patch_name: z.string().nullish(),
      // Unix seconds.
      patch_timestamp: int(),
    }),
  ),
});

export function toPatches(list: z.output<typeof patchListSchema>): Patch[] {
  return list.patches.map((patch) => ({
    patchNumber: patch.patch_number,
    patchName: patch.patch_name ?? patch.patch_number,
    releasedAt: new Date(patch.patch_timestamp * 1000),
  }));
}
