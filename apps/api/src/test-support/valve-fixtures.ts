import { readFileSync } from 'node:fs';
import { patchNotesSchema, type PatchNotes } from '../valve/index.ts';

export type ValveFixture =
  'patch-notes-7.42.json' | 'patch-notes-7.36-facets.json' | 'patch-list.json';

export function valveFixtureText(name: ValveFixture): string {
  return readFileSync(new URL(`../../fixtures/valve/${name}`, import.meta.url), 'utf8');
}

export function fixturePatchNotes(
  name: 'patch-notes-7.42.json' | 'patch-notes-7.36-facets.json' = 'patch-notes-7.42.json',
): PatchNotes {
  return patchNotesSchema.parse(JSON.parse(valveFixtureText(name)));
}
