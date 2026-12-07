import { describe, expect, it } from 'vitest';
import { computeMatchMetrics } from './compute.ts';
import { positionMetrics } from './positions.ts';
import { buildMatch, linear, TEST_CONSTANTS } from './test-match.ts';

const SERIES = { lh_t: linear(1), dn_t: linear(0), gold_t: linear(500), xp_t: linear(600) };

interface Spec {
  laneRole: number | null;
  netWorth: number;
  roaming?: boolean;
  xp?: number;
  kda?: [number, number, number];
}

function player(spec: Spec) {
  const [kills, deaths, assists] = spec.kda ?? [0, 0, 0];
  return {
    ...SERIES,
    xp_t: spec.xp === undefined ? SERIES.xp_t : [0, spec.xp],
    lane: spec.laneRole === 2 ? 2 : 1,
    lane_role: spec.laneRole,
    is_roaming: spec.roaming ?? false,
    net_worth: spec.netWorth,
    kills,
    deaths,
    assists,
  };
}

// A usual team: safe lane carry, mid, off laner, two supports, one of them in the safe lane.
const USUAL: Spec[] = [
  { laneRole: 1, netWorth: 20000 },
  { laneRole: 2, netWorth: 18000 },
  { laneRole: 3, netWorth: 15000 },
  { laneRole: 3, netWorth: 7000 },
  { laneRole: 1, netWorth: 6000 },
];

function metricsOf(radiant: Spec[], dire: Spec[] = USUAL) {
  const match = buildMatch([...radiant, ...dire].map(player));
  return computeMatchMetrics(match, TEST_CONSTANTS).positions;
}

function positionsOf(radiant: Spec[], dire: Spec[] = USUAL) {
  const block = metricsOf(radiant, dire);
  if (!block.applies) throw new Error(block.reason);
  return block.value.pairs.map((pair) => [
    pair.position,
    pair.radiant.netWorth,
    pair.radiant.basis,
  ]);
}

describe('positionMetrics', () => {
  it('takes the richest of each core lane for 1 to 3 and the rest by net worth for 4 and 5', () => {
    expect(positionsOf(USUAL)).toEqual([
      [1, 20000, 'safe lane'],
      [2, 18000, 'middle'],
      [3, 15000, 'off lane'],
      [4, 7000, 'net worth'],
      [5, 6000, 'net worth'],
    ]);
  });

  it('gives position 1 to the richer safe lane player even when the support is listed first', () => {
    const team = [USUAL[4], USUAL[1], USUAL[2], USUAL[3], USUAL[0]] as Spec[];

    expect(positionsOf(team)[0]).toEqual([1, 20000, 'safe lane']);
  });

  it('does not make a roaming or jungle player a core, and fills the gap by net worth', () => {
    const team: Spec[] = [
      { laneRole: 1, netWorth: 20000, roaming: true },
      { laneRole: 2, netWorth: 18000 },
      { laneRole: 3, netWorth: 15000 },
      { laneRole: 4, netWorth: 12000 },
      { laneRole: 1, netWorth: 6000 },
    ];

    expect(positionsOf(team)).toEqual([
      [1, 6000, 'safe lane'],
      [2, 18000, 'middle'],
      [3, 15000, 'off lane'],
      [4, 20000, 'net worth'],
      [5, 12000, 'net worth'],
    ]);
  });

  it('fills position 1 by net worth when no one was in the safe lane', () => {
    const team: Spec[] = [
      { laneRole: 2, netWorth: 20000 },
      { laneRole: 2, netWorth: 9000 },
      { laneRole: 3, netWorth: 15000 },
      { laneRole: 3, netWorth: 7000 },
      { laneRole: 3, netWorth: 5000 },
    ];

    expect(positionsOf(team)).toEqual([
      [1, 9000, 'net worth'],
      [2, 20000, 'middle'],
      [3, 15000, 'off lane'],
      [4, 7000, 'net worth'],
      [5, 5000, 'net worth'],
    ]);
  });

  it('sets the two sides side by side with differences and K/D/A', () => {
    const radiant = USUAL.map((spec, index) =>
      index === 0 ? { ...spec, xp: 9000, kda: [6, 2, 4] as [number, number, number] } : spec,
    );
    const dire = USUAL.map((spec, index) =>
      index === 0
        ? { ...spec, netWorth: 23000, xp: 10000, kda: [3, 0, 1] as [number, number, number] }
        : spec,
    );
    const block = metricsOf(radiant, dire);
    const pair = block.applies ? block.value.pairs[0] : undefined;

    expect(pair).toMatchObject({
      position: 1,
      netWorthDifference: -3000,
      xpDifference: -1000,
      kdaRadiant: 5,
      kdaDire: 4,
      radiant: { side: 'radiant', kills: 6, deaths: 2, assists: 4, xp: 9000 },
      dire: { side: 'dire', netWorth: 23000, xp: 10000 },
    });
  });

  it('does not apply without five players a side', () => {
    const match = buildMatch([...USUAL, ...USUAL.slice(0, 4)].map(player));
    const metrics = computeMatchMetrics(match, TEST_CONSTANTS);

    expect(positionMetrics(metrics.players)).toEqual({
      applies: false,
      reason: 'positions need five players a side: 5 and 4',
    });
  });

  it('does not apply when a lane role is missing', () => {
    const team = USUAL.map((spec, index) => (index === 3 ? { ...spec, laneRole: null } : spec));

    expect(metricsOf(team)).toEqual({
      applies: false,
      reason: 'lane role missing for 1 of 10 players',
    });
  });

  it('does not apply to an unparsed match', () => {
    const match = buildMatch([...USUAL, ...USUAL].map(player), { version: null });

    expect(computeMatchMetrics(match, TEST_CONSTANTS).positions.applies).toBe(false);
  });
});
