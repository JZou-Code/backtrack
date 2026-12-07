import { describe, expect, it } from 'vitest';
import { deathBands, deathMetrics } from './deaths.ts';
import { EMPTY_CONSTANTS } from './game-constants.ts';
import { buildMatch, TEST_CONSTANTS } from './test-match.ts';

const kill = (time: number, key: string) => ({ time, key });

describe('deathBands', () => {
  it('counts deaths per 10 minutes, with a death before the horn in the first band', () => {
    expect(deathBands([-20, 30, 599, 600, 1799], 1800)).toEqual([
      { from: 0, to: 600, count: 3 },
      { from: 600, to: 1200, count: 1 },
      { from: 1200, to: 1800, count: 1 },
    ]);
  });

  it('has one band for a match under 10 minutes', () => {
    expect(deathBands([], 300)).toEqual([{ from: 0, to: 600, count: 0 }]);
  });
});

describe('deathMetrics', () => {
  it('reads the player own deaths_log when there is one', () => {
    const match = buildMatch([
      { deaths: 2, deaths_log: [kill(700, 'npc_dota_hero_axe'), kill(100, 'npc_dota_hero_axe')] },
      { kills_log: [kill(5, 'npc_dota_hero_antimage')] },
    ]);
    const [player] = match.players;
    if (player === undefined) throw new Error('no player');

    const result = deathMetrics(player, match, TEST_CONSTANTS);

    expect(result).toEqual({
      applies: true,
      value: {
        source: 'deaths_log',
        times: [100, 700],
        inFirstTenMinutes: 1,
        perTenMinutes: [
          { from: 0, to: 600, count: 1 },
          { from: 600, to: 1200, count: 1 },
          { from: 1200, to: 1800, count: 0 },
        ],
        total: 2,
        found: 2,
        mismatch: null,
      },
    });
  });

  it('finds deaths in the other players kills_log by the hero name', () => {
    const match = buildMatch([
      { hero_id: 1, deaths: 3 },
      {
        hero_id: 2,
        kills_log: [kill(-10, 'npc_dota_hero_antimage'), kill(50, 'npc_dota_hero_bane')],
      },
      {
        hero_id: 6,
        kills_log: [kill(1300, 'npc_dota_hero_antimage'), kill(90, 'npc_dota_hero_antimage')],
      },
    ]);
    const [player] = match.players;
    if (player === undefined) throw new Error('no player');

    const result = deathMetrics(player, match, TEST_CONSTANTS);

    expect(result.applies && result.value).toMatchObject({
      source: 'kills_log',
      times: [-10, 90, 1300],
      inFirstTenMinutes: 2,
      found: 3,
      mismatch: null,
    });
  });

  it.each([
    [5, 3, -2],
    [2, 3, 1],
  ])('reports a total of %i against %i found, a difference of %i', (total, found, difference) => {
    const match = buildMatch([
      { hero_id: 1, deaths: total },
      {
        kills_log: [
          kill(10, 'npc_dota_hero_antimage'),
          kill(20, 'npc_dota_hero_antimage'),
          kill(30, 'npc_dota_hero_antimage'),
        ],
      },
    ]);
    const [player] = match.players;
    if (player === undefined) throw new Error('no player');

    const result = deathMetrics(player, match, TEST_CONSTANTS);

    expect(result.applies && result.value.mismatch).toEqual({
      total,
      found,
      difference,
      kind: difference > 0 ? 'more_in_logs' : 'fewer_in_logs',
    });
  });

  it('reports an empty deaths_log against a non-zero total', () => {
    const match = buildMatch([{ deaths: 2, deaths_log: [] }]);
    const [player] = match.players;
    if (player === undefined) throw new Error('no player');

    expect(deathMetrics(player, match, TEST_CONSTANTS)).toMatchObject({
      applies: true,
      value: {
        source: 'deaths_log',
        found: 0,
        mismatch: { total: 2, found: 0, difference: -2, kind: 'fewer_in_logs' },
      },
    });
  });

  it('says when there is no log to read', () => {
    const match = buildMatch([{ deaths: 1 }, {}]);
    const [player] = match.players;
    if (player === undefined) throw new Error('no player');

    expect(deathMetrics(player, match, TEST_CONSTANTS)).toEqual({
      applies: false,
      reason: 'series missing: deaths_log and every kills_log',
    });
  });

  it('says when the hero name is not known', () => {
    const match = buildMatch([{ deaths: 1 }, { kills_log: [] }]);
    const [player] = match.players;
    if (player === undefined) throw new Error('no player');

    expect(deathMetrics(player, match, EMPTY_CONSTANTS)).toEqual({
      applies: false,
      reason: 'no deaths_log, and no hero constants to find the hero in kills_log',
    });
  });
});
