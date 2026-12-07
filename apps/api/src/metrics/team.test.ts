import { describe, expect, it } from 'vitest';
import {
  leadMetrics,
  OBJECTIVES_LEFT_OUT,
  objectiveMetrics,
  teamfightMetrics,
  WINNER_DEFICIT_RULE,
  worstDeficitShare,
} from './team.ts';
import { buildMatch, TEST_CONSTANTS } from './test-match.ts';

// A rule from minute 1, so short test series reach it.
const FROM_ONE = { shareThreshold: 0.1, fromMinute: 1 };

function lead(
  series: number[],
  radiantWin = true,
  totals: number[] | null = null,
  rule = FROM_ONE,
) {
  const result = leadMetrics(series, 'radiant_gold_adv', radiantWin, totals, rule);
  if (!result.applies) throw new Error(result.reason);
  return result.value;
}

describe('leadMetrics', () => {
  it('finds the largest lead of each side with its minute', () => {
    const metrics = lead([0, 100, -300, 500, -200]);

    expect(metrics.largestRadiantLead).toEqual({ value: 500, minute: 3 });
    expect(metrics.largestDireLead).toEqual({ value: 300, minute: 2 });
  });

  it('keeps the earliest minute when a lead is tied', () => {
    const metrics = lead([0, 400, 400, -400, -400]);

    expect(metrics.largestRadiantLead).toEqual({ value: 400, minute: 1 });
    expect(metrics.largestDireLead).toEqual({ value: 400, minute: 3 });
  });

  it('keeps the whole series', () => {
    expect(lead([0, 100, -300]).series).toEqual([0, 100, -300]);
  });

  it('gives null for a side that never led', () => {
    expect(lead([0, 10, 20]).largestDireLead).toBeNull();
    expect(lead([0, -10]).largestRadiantLead).toBeNull();
  });

  it('reads the lead at 10, 20 and 30 minutes, or says the match ended first', () => {
    const series = Array.from({ length: 25 }, (_, minute) => minute * 100);

    expect(lead(series).marks).toEqual([
      { minute: 10, value: { applies: true, value: 1000 } },
      { minute: 20, value: { applies: true, value: 2000 } },
      { minute: 30, value: { applies: false, reason: 'the match ended before 30:00' } },
    ]);
  });

  it('finds the largest change within 5 minutes, in either direction', () => {
    // Minute 4 to 7 drops 1000. No other window of up to 5 minutes moves as much.
    const series = [0, 100, 200, 300, 800, 500, 100, -200, 300, 400];

    expect(lead(series).largestSwing).toEqual({ fromMinute: 4, toMinute: 7, change: -1000 });
  });

  it('does not look past 5 minutes', () => {
    // 200 a minute: 1400 over 7 minutes, but at most 1000 within 5.
    const series = [0, 200, 400, 600, 800, 1000, 1200, 1400];

    expect(lead(series).largestSwing).toEqual({ fromMinute: 0, toMinute: 5, change: 1000 });
  });

  it('keeps the earliest window when two swings are the same size', () => {
    expect(lead([0, 500, 0, 500]).largestSwing).toEqual({
      fromMinute: 0,
      toMinute: 1,
      change: 500,
    });
  });

  it('has no swing for a series of one minute', () => {
    expect(lead([0]).largestSwing).toBeNull();
  });

  it('gives the Radiant winner deficit as a positive number and as a share', () => {
    const metrics = lead([0, -2000, -6000, 3000], true, [1000, 20000, 40000, 60000]);

    expect(metrics.winner).toEqual({
      side: 'radiant',
      shareThreshold: 0.1,
      fromMinute: 1,
      worstDeficit: { value: 6000, minute: 2 },
      worstShare: { minute: 2, value: 6000, total: 40000, share: 0.15 },
      behindByMoreThanThreshold: true,
    });
  });

  it('reads the deficit of a Dire winner from positive values', () => {
    expect(lead([0, 4000, -1000], false, [1000, 50000, 60000]).winner).toEqual({
      side: 'dire',
      shareThreshold: 0.1,
      fromMinute: 1,
      worstDeficit: { value: 4000, minute: 1 },
      worstShare: { minute: 1, value: 4000, total: 50000, share: 0.08 },
      behindByMoreThanThreshold: false,
    });
  });

  it('picks the minute with the largest share, not the largest deficit', () => {
    const metrics = lead([0, -3000, -6000], true, [1000, 20000, 80000]);

    expect(metrics.winner.worstDeficit).toEqual({ value: 6000, minute: 2 });
    expect(metrics.winner.worstShare).toMatchObject({ minute: 1, share: 0.15 });
  });

  it('does not count a share equal to the threshold as more than it', () => {
    expect(lead([0, -5000], true, [1000, 50000]).winner.behindByMoreThanThreshold).toBe(false);
  });

  it('leaves out the minutes before the start minute', () => {
    const rule = { shareThreshold: 0.1, fromMinute: 2 };
    const metrics = lead([0, -5000, -1000], true, [1000, 10000, 30000], rule);

    expect(metrics.winner.worstDeficit).toEqual({ value: 5000, minute: 1 });
    expect(metrics.winner.worstShare).toMatchObject({ minute: 2, value: 1000 });
    expect(metrics.winner.behindByMoreThanThreshold).toBe(false);
  });

  it('flags nothing when the totals are not in the data', () => {
    const metrics = lead([0, -9000], true, null);

    expect(metrics.winner.worstShare).toBeNull();
    expect(metrics.winner.behindByMoreThanThreshold).toBe(false);
  });

  it('uses ten percent from 10:00 by default', () => {
    expect(WINNER_DEFICIT_RULE).toEqual({ shareThreshold: 0.1, fromMinute: 10 });
    const series = Array.from({ length: 12 }, (_, minute) => (minute === 11 ? -2000 : -9000));
    const totals = Array.from({ length: 12 }, () => 18000);

    expect(worstDeficitShare(series, totals, true)).toMatchObject({ minute: 10, value: 9000 });
  });

  it('says when the winner was never behind', () => {
    expect(lead([0, 10], true).winner.worstDeficit).toBeNull();
  });

  it('says when the series is missing or empty', () => {
    expect(leadMetrics(null, 'radiant_gold_adv', true)).toEqual({
      applies: false,
      reason: 'series missing: radiant_gold_adv',
    });
    expect(leadMetrics([], 'radiant_xp_adv', true)).toEqual({
      applies: false,
      reason: 'series empty: radiant_xp_adv',
    });
  });
});

const fightPlayer = (deaths: number, gold: number | null, xp: number | null) => ({
  deaths,
  gold_delta: gold,
  xp_delta: xp,
});

describe('teamfightMetrics', () => {
  it('adds up deaths, gold and xp per side', () => {
    const match = buildMatch([{}, {}, {}, {}, {}, {}, {}, {}, {}, {}], {
      teamfights: [
        {
          start: 300,
          end: 340,
          players: [
            fightPlayer(1, 100, 10),
            fightPlayer(0, 200, 20),
            fightPlayer(0, 0, 0),
            fightPlayer(0, 0, 0),
            fightPlayer(0, 0, 0),
            fightPlayer(2, -50, 5),
            fightPlayer(0, 0, 0),
            fightPlayer(0, 0, 0),
            fightPlayer(0, 0, 0),
            fightPlayer(1, 25, 5),
          ],
        },
      ],
    });

    expect(teamfightMetrics(match)).toEqual({
      applies: true,
      value: {
        count: 1,
        fights: [
          {
            start: 300,
            end: 340,
            deaths: { radiant: 1, dire: 3 },
            gold: { radiant: 300, dire: -25 },
            xp: { radiant: 30, dire: 10 },
          },
        ],
      },
    });
  });

  it('gives null gold when a player lacks it', () => {
    const match = buildMatch([{}, {}], {
      teamfights: [{ start: 1, end: 2, players: [fightPlayer(0, null, 1), fightPlayer(0, 1, 1)] }],
    });

    const result = teamfightMetrics(match);

    expect(result.applies && result.value.fights[0]?.gold).toBeNull();
  });

  it('gives a count of 0 for a match with no teamfights', () => {
    expect(teamfightMetrics(buildMatch([{}], { teamfights: [] }))).toEqual({
      applies: true,
      value: { count: 0, fights: [] },
    });
  });

  it('says when teamfights are missing or have the wrong number of players', () => {
    expect(teamfightMetrics(buildMatch([{}]))).toEqual({
      applies: false,
      reason: 'teamfights missing or in an unexpected shape',
    });
    expect(
      teamfightMetrics(buildMatch([{}, {}], { teamfights: [{ start: 1, end: 2, players: [{}] }] })),
    ).toEqual({
      applies: false,
      reason: 'a teamfight lists a different number of players than the match',
    });
  });

  it('turns teamfights in an unexpected shape into missing ones', () => {
    expect(teamfightMetrics(buildMatch([{}], { teamfights: [{ begin: 1 }] }))).toMatchObject({
      applies: false,
    });
  });
});

describe('objectiveMetrics', () => {
  const players = [{}, {}, {}, {}, {}, {}, {}, {}, {}, {}];

  it('reads first blood, towers lost and Roshan kills per side', () => {
    const match = buildMatch(players, {
      first_blood_time: 0,
      objectives: [
        {
          time: -22,
          type: 'CHAT_MESSAGE_FIRSTBLOOD',
          key: '6',
          player_slot: 3,
          victim_player_slot: 129,
        },
        { time: 675, type: 'building_kill', key: 'npc_dota_goodguys_tower1_bot' },
        { time: 900, type: 'building_kill', key: 'npc_dota_badguys_tower2_mid' },
        { time: 950, type: 'building_kill', key: 'npc_dota_badguys_melee_rax_top' },
        { time: 2100, type: 'building_kill', key: 'npc_dota_badguys_tower4' },
        { time: 1182, type: 'CHAT_MESSAGE_ROSHAN_KILL', team: 3 },
        { time: 1981, type: 'CHAT_MESSAGE_ROSHAN_KILL', team: 2 },
        { time: 2000, type: 'CHAT_MESSAGE_COURIER_LOST', team: 3 },
      ],
    });

    expect(objectiveMetrics(match, TEST_CONSTANTS)).toEqual({
      applies: true,
      value: {
        firstBlood: {
          time: -22,
          firstBloodTimeField: 0,
          side: 'radiant',
          killer: { playerSlot: 3, heroName: 'Bloodseeker' },
          victim: { playerSlot: 129, heroName: 'Earthshaker' },
        },
        towersLost: {
          radiant: [{ time: 675, tier: 1, lane: 'bottom' }],
          dire: [
            { time: 900, tier: 2, lane: 'middle' },
            { time: 2100, tier: 4, lane: null },
          ],
        },
        roshanKills: { radiant: [1981], dire: [1182] },
        leftOut: OBJECTIVES_LEFT_OUT,
      },
    });
  });

  it('gives a first blood with no players when the objective names none', () => {
    const match = buildMatch(players, {
      objectives: [{ time: 80, type: 'CHAT_MESSAGE_FIRSTBLOOD' }],
    });

    expect(objectiveMetrics(match, TEST_CONSTANTS)).toMatchObject({
      value: { firstBlood: { time: 80, side: null, killer: null, victim: null } },
    });
  });

  it('gives no first blood when there is none, and says when objectives are missing', () => {
    expect(objectiveMetrics(buildMatch([{}], { objectives: [] }), TEST_CONSTANTS)).toMatchObject({
      applies: true,
      value: { firstBlood: null, towersLost: { radiant: [], dire: [] } },
    });
    expect(objectiveMetrics(buildMatch([{}]), TEST_CONSTANTS)).toEqual({
      applies: false,
      reason: 'objectives missing or in an unexpected shape',
    });
  });
});
