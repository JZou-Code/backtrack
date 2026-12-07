import { describe, expect, it } from 'vitest';
import { computeMatchMetrics } from './compute.ts';
import { RADAR_AXES } from './radar.ts';
import { buildMatch, linear, SLOTS, TEST_CONSTANTS } from './test-match.ts';

const SERIES = { lh_t: linear(1), dn_t: linear(0), gold_t: linear(500), xp_t: linear(600) };

const LANE_ROLES = [1, 2, 3, 3, 1];

function player(index: number, extra: Record<string, unknown> = {}) {
  return {
    ...SERIES,
    lane: 1,
    lane_role: LANE_ROLES[index % 5],
    is_roaming: false,
    net_worth: 10000 + index * 1000,
    kills: index % 5,
    deaths: index % 5,
    assists: 2,
    hero_damage: 1000 * (index + 1),
    tower_damage: 100 * (index + 1),
    hero_healing: index === 4 ? 500 : 0,
    obs_placed: index === 3 ? 10 : 0,
    sen_placed: index === 3 ? 10 : 0,
    camps_stacked: index === 4 ? 4 : 0,
    stuns: index === 9 ? 30 : 0,
    ...extra,
  };
}

function radarOf(
  players = Array.from({ length: 10 }, (_, index) => player(index)),
  overrides = {},
) {
  const block = computeMatchMetrics(buildMatch(players, overrides), TEST_CONSTANTS).radar;
  if (!block.applies) throw new Error(block.reason);
  return block.value;
}

describe('radarMetrics', () => {
  it('scores every axis against the best of the ten players', () => {
    const radar = radarOf();
    const last = radar.players[9];

    expect(radar.axes).toEqual(RADAR_AXES);
    expect(radar.missing).toEqual([]);
    expect(last?.values.farm).toEqual({ raw: 19000, score: 100 });
    expect(last?.values.damage).toEqual({ raw: 10000, score: 100 });
    expect(radar.players[0]?.values.damage).toEqual({ raw: 1000, score: 10 });
    expect(radar.players[4]?.values.push).toEqual({ raw: 500, score: 50 });
  });

  it('takes fight as kills plus assists over the team kills', () => {
    // Radiant kills: 0 + 1 + 2 + 3 + 4 = 10.
    const radar = radarOf();

    expect(radar.players[0]?.values.fight?.raw).toBeCloseTo(0.2);
    expect(radar.players[4]?.values.fight?.raw).toBeCloseTo(0.6);
    expect(radar.players[4]?.values.fight?.score).toBe(100);
  });

  it('gives survival 100 for the fewest deaths and less for more', () => {
    const radar = radarOf();

    expect(radar.players[0]?.values.survival).toEqual({ raw: 0, score: 100 });
    expect(radar.players[4]?.values.survival).toEqual({ raw: 4, score: 20 });
  });

  it('averages the support parts someone did at all, then scores against the best', () => {
    const radar = radarOf();
    const support = (index: number) => radar.players[index]?.values.support?.score;

    // Healing, wards, stacks and stuns are each done by one player: each of those is half the best
    // of two parts, or a quarter for one part.
    expect(radar.players[4]?.support).toEqual({
      healing: 500,
      wardsPlaced: 0,
      campsStacked: 4,
      stunSeconds: 0,
    });
    expect(support(4)).toBe(100);
    expect(support(3)).toBe(50);
    expect(support(9)).toBe(50);
    expect(support(0)).toBe(0);
  });

  it('defaults to each side position 1', () => {
    const radar = radarOf();

    expect(radar.defaults).toEqual({ radiant: SLOTS[4], dire: SLOTS[9] });
  });

  it('shows the axes an unparsed match has and says why the others are missing', () => {
    const players = Array.from({ length: 10 }, (_, index) =>
      player(index, { obs_placed: null, sen_placed: null, camps_stacked: null, stuns: null }),
    );
    const radar = radarOf(players, { version: null });

    expect(radar.axes).toEqual(['farm', 'damage', 'push', 'fight', 'survival']);
    expect(radar.missing).toEqual([
      { axis: 'support', reason: 'wards, stacks and stun time come only from a parsed replay' },
    ]);
    expect(radar.players[0]?.support).toBeNull();
  });

  it('falls back to the middle player, then the richest, when positions do not apply', () => {
    const players = Array.from({ length: 10 }, (_, index) =>
      player(index, { lane_role: index === 1 ? 2 : null }),
    );
    const radar = radarOf(players);

    expect(radar.defaults).toEqual({ radiant: SLOTS[1], dire: SLOTS[9] });
  });

  it('leaves out damage when one player has none in the data', () => {
    const players = Array.from({ length: 10 }, (_, index) =>
      player(index, index === 5 ? { hero_damage: null } : {}),
    );

    expect(radarOf(players).missing).toContainEqual({
      axis: 'damage',
      reason: 'hero damage is not in this match data',
    });
  });

  it('does not apply when fewer than five axes are in the data', () => {
    const players = Array.from({ length: 10 }, (_, index) =>
      player(index, {
        hero_damage: null,
        tower_damage: null,
        obs_placed: null,
        sen_placed: null,
        camps_stacked: null,
        stuns: null,
      }),
    );
    const block = computeMatchMetrics(buildMatch(players, { version: null }), TEST_CONSTANTS).radar;

    expect(block).toEqual({
      applies: false,
      reason:
        'the chart needs at least 5 axes and this match data has 3: hero damage is not in this match data; tower damage is not in this match data; wards, stacks and stun time come only from a parsed replay',
    });
  });

  it('does not apply to a game without ten players or outside the standard modes', () => {
    const nine = buildMatch(Array.from({ length: 9 }, (_, index) => player(index)));
    const turbo = buildMatch(
      Array.from({ length: 10 }, (_, index) => player(index)),
      { game_mode: 23 },
    );

    expect(computeMatchMetrics(nine, TEST_CONSTANTS).radar.applies).toBe(false);
    expect(computeMatchMetrics(turbo, TEST_CONSTANTS).radar.applies).toBe(false);
  });
});
