import { readFileSync } from 'node:fs';
import { matchSchema, type OpenDotaMatch } from '../opendota/index.ts';

export type MatchFixture = 'match-parsed.json' | 'match-unparsed.json';

export function fixtureText(name: MatchFixture): string {
  return readFileSync(new URL(`../../fixtures/opendota/${name}`, import.meta.url), 'utf8');
}

export function fixtureMatch(name: MatchFixture): OpenDotaMatch {
  return matchSchema.parse(JSON.parse(fixtureText(name)));
}
