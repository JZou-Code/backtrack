import { describe, expect, it } from 'vitest';
import type { OpenDotaMatch } from '../opendota/index.ts';
import { laningMetrics } from './laning.ts';
import { buildMatch, linear, TEST_CONSTANTS } from './test-match.ts';
import type { LaneComparison, LanePair, LaningMetrics } from './types.ts';

// Series where the value at minute m is m times the given step.
function series(lh: number, gold: number, extra: Record<string, unknown> = {}) {
  return {
    lh_t: linear(lh),
    dn_t: linear(1),
    gold_t: linear(gold),
    xp_t: linear(gold * 2),
    ...extra,
  };
}

// Slots 0-4 Radiant, 128-132 Dire. Radiant 0 and 1 bottom, 2 middle, 3 and 4 top; Dire the same.
function tenPlayers(changes: Record<number, Record<string, unknown>> = {}): OpenDotaMatch {
  const lanes = [1, 1, 2, 3, 3, 1, 1, 2, 3, 3];
  const netWorths = [9000, 4000, 8000, 7000, 3000, 8500, 3500, 9500, 6000, 2000];
  return buildMatch(
    lanes.map((lane, index) => ({
      lane,
      net_worth: netWorths[index],
      ...series(index + 1, (index + 1) * 10),
      ...changes[index],
    })),
  );
}

function laningOf(match: OpenDotaMatch, index: number): LaningMetrics {
  const player = match.players[index];
  if (player === undefined) throw new Error('no player');
  const result = laningMetrics(player, match, TEST_CONSTANTS);
  if (!result.applies) throw new Error(result.reason);
  return result.value;
}

function pairOf(comparison: LaneComparison): LanePair {
  if (!comparison.pair.applies) throw new Error(comparison.pair.reason);
  return comparison.pair.value;
}

function comparisonOf(match: OpenDotaMatch, index: number): LaneComparison {
  const comparison = laningOf(match, index).comparison;
  if (!comparison.applies) throw new Error(comparison.reason);
  return comparison.value;
}

describe('laningMetrics', () => {
  it('reads the lane facts at 5:00 and 10:00', () => {
    const laning = laningOf(tenPlayers(), 0);

    expect(laning).toMatchObject({ laneId: 1, lane: 'bottom', roaming: false });
    expect(laning.marks).toEqual([
      { minute: 5, value: { applies: true, value: { lastHits: 5, denies: 5, gold: 50, xp: 100 } } },
      {
        minute: 10,
        value: { applies: true, value: { lastHits: 10, denies: 10, gold: 100, xp: 200 } },
      },
    ]);
    expect(laning.opponents).toEqual([
      { playerSlot: 128, heroName: 'Drow Ranger' },
      { playerSlot: 129, heroName: 'Earthshaker' },
    ]);
  });

  it('pairs the players of a 2 against 2 lane by final net worth rank', () => {
    const match = tenPlayers();
    // Radiant bottom: slot 0 (9000) rank 1, slot 1 (4000) rank 2.
    // Dire bottom: slot 128 (8500) rank 1, slot 129 (3500) rank 2.
    const first = comparisonOf(match, 0);
    const second = comparisonOf(match, 1);

    expect(first).toMatchObject({ rank: 1, ownPlayers: 2, enemyPlayers: 2 });
    expect(pairOf(first).opponent).toEqual({
      playerSlot: 128,
      heroName: 'Drow Ranger',
      netWorth: 8500,
    });
    expect(second.rank).toBe(2);
    expect(pairOf(second).opponent.playerSlot).toBe(129);
    expect(pairOf(comparisonOf(match, 6)).opponent.playerSlot).toBe(1);
  });

  it('gives this player minus the paired enemy at 5:00 and 10:00', () => {
    // Slot 0 gains 1 LH and 10 gold a minute, slot 128 gains 6 and 60.
    expect(pairOf(comparisonOf(tenPlayers(), 0)).differences).toEqual([
      {
        minute: 5,
        value: { applies: true, value: { lastHits: -25, denies: 0, gold: -250, xp: -500 } },
      },
      {
        minute: 10,
        value: { applies: true, value: { lastHits: -50, denies: 0, gold: -500, xp: -1000 } },
      },
    ]);
  });

  it('adds up both sides of the lane at 10:00', () => {
    // Radiant bottom: slots 0 and 1, gold 100 + 200. Dire bottom: 128 and 129, 600 + 700.
    expect(comparisonOf(tenPlayers(), 1).totalsAt10).toEqual({
      applies: true,
      value: {
        ownPlayers: [0, 1],
        enemyPlayers: [128, 129],
        ownGold: 300,
        enemyGold: 1300,
        goldDifference: -1000,
        ownXp: 600,
        enemyXp: 2600,
        xpDifference: -2000,
      },
    });
  });

  it('ranks the lower slot first when two players have the same net worth', () => {
    const match = tenPlayers({ 5: { net_worth: 5000 }, 6: { net_worth: 5000 } });

    expect(pairOf(comparisonOf(match, 0)).opponent.playerSlot).toBe(128);
    expect(pairOf(comparisonOf(match, 1)).opponent.playerSlot).toBe(129);
  });

  it('pairs by rank in a 1 against 2 lane and leaves the second enemy without a pair', () => {
    // Slot 1 goes to the jungle: Radiant bottom is slot 0 alone against 128 and 129.
    const match = tenPlayers({ 1: { lane: 4 } });

    expect(pairOf(comparisonOf(match, 0)).opponent.playerSlot).toBe(128);
    const unpaired = comparisonOf(match, 6);
    expect(unpaired).toMatchObject({ rank: 2, ownPlayers: 2, enemyPlayers: 1 });
    expect(unpaired.pair).toEqual({
      applies: false,
      reason: 'no enemy at net worth rank 2 in the lane',
    });
    expect(unpaired.totalsAt10.applies).toBe(true);
  });

  it('gives the facts but no comparison for a player in the jungle', () => {
    const laning = laningOf(tenPlayers({ 1: { lane: 4 } }), 1);

    expect(laning.lane).toBe('Radiant jungle');
    expect(laning.marks[1]?.value.applies).toBe(true);
    expect(laning.opponents).toEqual([]);
    expect(laning.comparison).toEqual({ applies: false, reason: 'the player was in the jungle' });
  });

  it('gives no comparison for a roaming player, and leaves the roamer out of lane totals', () => {
    const match = tenPlayers({ 1: { is_roaming: true } });

    expect(laningOf(match, 1).comparison).toEqual({
      applies: false,
      reason: 'the player was roaming',
    });
    const totals = comparisonOf(match, 0).totalsAt10;
    expect(totals.applies && totals.value.ownPlayers).toEqual([0]);
  });

  it('gives no comparison when no enemy shared the lane', () => {
    const match = tenPlayers({ 7: { lane: 1 } });

    expect(laningOf(match, 2).comparison).toEqual({
      applies: false,
      reason: 'no enemy in the same lane',
    });
  });

  it('gives no comparison for a 1 against 3 lane', () => {
    const match = tenPlayers({ 1: { lane: 3 }, 7: { lane: 1 } });

    expect(laningOf(match, 0).comparison).toEqual({
      applies: false,
      reason: 'uneven lane: 1 against 3',
    });
  });

  it('gives no comparison when the lane is not in the data', () => {
    expect(laningOf(tenPlayers({ 0: { lane: null } }), 0)).toMatchObject({
      lane: 'unknown',
      comparison: { applies: false, reason: 'no lane in the data' },
    });
  });

  it('says which series is missing for one player and still works for the others', () => {
    const match = tenPlayers({ 1: { gold_t: null } });
    const missing = match.players[1];
    if (missing === undefined) throw new Error('no player');

    expect(laningMetrics(missing, match, TEST_CONSTANTS)).toEqual({
      applies: false,
      reason: 'series missing: gold_t',
    });
    expect(comparisonOf(match, 0).totalsAt10).toEqual({
      applies: false,
      reason: 'slot 1: series missing: gold_t',
    });
    expect(laningOf(match, 2).comparison.applies).toBe(true);
  });

  it('gives no pair when the paired enemy misses a series, and keeps the lane totals', () => {
    const match = tenPlayers({ 5: { lh_t: null } });
    const comparison = comparisonOf(match, 0);

    expect(comparison.pair).toEqual({ applies: false, reason: "opponent's series missing: lh_t" });
    expect(comparison.totalsAt10.applies).toBe(true);
  });

  it('marks 10:00 as missing in a match that ended earlier', () => {
    const short = buildMatch(
      [
        {
          lane: 2,
          ...series(1, 10, {
            lh_t: linear(1, 8),
            dn_t: linear(1, 8),
            gold_t: linear(10, 8),
            xp_t: linear(20, 8),
          }),
        },
        {
          lane: 2,
          ...series(1, 10, {
            lh_t: linear(1, 8),
            dn_t: linear(1, 8),
            gold_t: linear(10, 8),
            xp_t: linear(20, 8),
          }),
        },
      ],
      { duration: 450 },
    );
    const player = short.players[0];
    if (player === undefined) throw new Error('no player');
    const result = laningMetrics(player, short, TEST_CONSTANTS);

    expect(result.applies && result.value.marks[1]).toEqual({
      minute: 10,
      value: { applies: false, reason: 'the match ended before 10:00' },
    });
  });
});
