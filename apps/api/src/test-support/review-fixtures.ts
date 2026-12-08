import type { MatchMetrics, PatchChanges } from '@backtrack/shared';
import { readFileSync } from 'node:fs';
import { parseGameConstants } from '../metrics/index.ts';
import { toolMatchSchema, type ToolData } from '../review/tools/index.ts';

// Real API answers, version 4 metrics: 8855104859 (ranked all pick, 7.41d, Wraith King in slot 2)
// and 9124853730 (captains mode, 7.42a).
export type ReviewFixture = '8855104859' | '9124853730';

function read(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../../fixtures/review/${name}.json`, import.meta.url), 'utf8'),
  );
}

export function reviewFixture(matchId: ReviewFixture): {
  metrics: MatchMetrics;
  changes: PatchChanges;
} {
  return {
    metrics: read(`metrics-${matchId}`) as MatchMetrics,
    changes: read(`changes-${matchId}`) as PatchChanges,
  };
}

// The tool data of 8855104859: the stored blob cut to what the tools read, its metrics and notes,
// and the 7.41f constants it uses, cut to its heroes, items and abilities.
export function toolDataFixture(): ToolData {
  const constants = read('constants-7.41f') as {
    heroes: Record<string, unknown>;
    items: Record<string, unknown>;
    abilities: Record<string, unknown>;
    ability_ids: Record<string, unknown>;
  };
  const { metrics, changes } = reviewFixture('8855104859');
  return {
    match: toolMatchSchema.parse(read('match-8855104859')),
    metrics,
    changes,
    constants: parseGameConstants(
      '7.41f',
      constants.heroes,
      constants.items,
      constants.ability_ids,
      constants.abilities,
    ),
    values: { heroes: constants.heroes, items: constants.items, abilities: constants.abilities },
    matchPatch: '7.41d',
    constantsPatch: '7.41f',
  };
}
