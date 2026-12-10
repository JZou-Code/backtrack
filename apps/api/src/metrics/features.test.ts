import { describe, expect, it } from 'vitest';
import { damageTakenMetrics } from './damage-taken.ts';
import { draftMetrics } from './draft.ts';
import { buybackTimes, connectionMetrics, pauseMetrics } from './events.ts';
import { lanePositions, mapImage, wardMetrics } from './map.ts';
import { runeMetrics } from './runes.ts';
import { buildMatch, TEST_CONSTANTS } from './test-match.ts';

const TEN = Array.from({ length: 10 }, () => ({}));

// Picks covering the ten heroes (1 to 5 Radiant, 6 to 10 Dire) after the given bans.
function draft(bans: { team: number; hero_id: number }[], extra: object[] = []) {
  const picks = Array.from({ length: 10 }, (_, i) => ({
    team: i < 5 ? 0 : 1,
    hero_id: i + 1,
    is_pick: true,
  }));
  return [...bans.map((b) => ({ ...b, is_pick: false })), ...picks, ...extra].map(
    (entry, order) => ({ ...entry, order }),
  );
}

describe('draftMetrics', () => {
  it('keeps the order of a Captains Mode draft and names each hero', () => {
    const match = buildMatch(TEN, {
      game_mode: 2,
      picks_bans: draft([
        { team: 0, hero_id: 20 },
        { team: 1, hero_id: 21 },
      ]),
    });
    const block = draftMetrics(match, TEST_CONSTANTS);
    if (!block.applies) throw new Error(block.reason);

    expect(block.value.order).toBe('sequence');
    expect(block.value.entries[0]).toMatchObject({ order: 0, side: 'radiant', kind: 'ban' });
    expect(block.value.entries[2]).toMatchObject({
      side: 'radiant',
      kind: 'pick',
      heroName: 'Anti-Mage',
      played: true,
    });
  });

  it('keeps the order of a Captains Draft, as the real matches list it', () => {
    // 6 bans alternating between the teams, then 10 picks in turns, as in 9133317888.
    const sequence = [1, 0, 1, 0, 1, 0].map((team, i) => ({
      team,
      hero_id: 20 + i,
      is_pick: false,
    }));
    const pickTeams = [1, 0, 0, 1, 1, 0, 0, 1, 1, 0];
    const next = { radiant: 1, dire: 6 };
    const picks = pickTeams.map((team) => {
      const side = team === 0 ? 'radiant' : 'dire';
      const hero_id = next[side];
      next[side] += 1;
      return { team, hero_id, is_pick: true };
    });
    const match = buildMatch(TEN, {
      game_mode: 16,
      picks_bans: [...sequence, ...picks].map((entry, order) => ({ ...entry, order })),
    });
    const block = draftMetrics(match, TEST_CONSTANTS);
    if (!block.applies) throw new Error(block.reason);

    expect(block.value.order).toBe('sequence');
    expect(block.value.entries.slice(0, 2).map((e) => [e.kind, e.side])).toEqual([
      ['ban', 'dire'],
      ['ban', 'radiant'],
    ]);
  });

  it('lists the picks of other modes, and marks a pick no one played', () => {
    const match = buildMatch(TEN, {
      game_mode: 22,
      picks_bans: draft([], [{ team: 0, hero_id: 30, is_pick: true }]),
    });
    const block = draftMetrics(match, TEST_CONSTANTS);
    if (!block.applies) throw new Error(block.reason);

    expect(block.value.order).toBe('listed');
    expect(block.value.entries.at(-1)).toMatchObject({ heroId: 30, kind: 'pick', played: false });
  });

  it("gives a ban outside Captains Mode no side: it was the whole match's", () => {
    const bans = [
      { team: 0, hero_id: 20 },
      { team: 1, hero_id: 21 },
    ];
    const listed = draftMetrics(
      buildMatch(TEN, { game_mode: 22, picks_bans: draft(bans) }),
      TEST_CONSTANTS,
    );
    const captains = draftMetrics(
      buildMatch(TEN, { game_mode: 2, picks_bans: draft(bans) }),
      TEST_CONSTANTS,
    );
    if (!listed.applies || !captains.applies) throw new Error('no draft');

    expect(listed.value.entries.filter((e) => e.kind === 'ban').map((e) => e.side)).toEqual([
      null,
      null,
    ]);
    expect(captains.value.entries.filter((e) => e.kind === 'ban').map((e) => e.side)).toEqual([
      'radiant',
      'dire',
    ]);
  });

  it('does not apply without picks and bans, without every hero picked, or with an odd team', () => {
    expect(draftMetrics(buildMatch(TEN), TEST_CONSTANTS)).toEqual({
      applies: false,
      reason: 'OpenDota lists no picks or bans for this match',
    });
    // An ordered draft must cover the ten heroes; another mode's draft is shown for its bans.
    const bansOnly = (game_mode: number) =>
      buildMatch(TEN, {
        game_mode,
        picks_bans: [{ order: 0, team: 0, hero_id: 20, is_pick: false }],
      });
    expect(draftMetrics(bansOnly(2), TEST_CONSTANTS)).toEqual({
      applies: false,
      reason: 'the draft lists 0 of the 10 heroes played',
    });
    expect(draftMetrics(bansOnly(22), TEST_CONSTANTS)).toMatchObject({
      applies: true,
      value: { order: 'listed', entries: [{ kind: 'ban', side: null }] },
    });
    const odd = buildMatch(TEN, { picks_bans: draft([{ team: 2, hero_id: 20 }]) });
    expect(draftMetrics(odd, TEST_CONSTANTS)).toMatchObject({ applies: false });
  });
});

describe('pauses, disconnects and buybacks', () => {
  it('lists the pauses in time order with their total, and says when the parse has none', () => {
    const match = buildMatch(TEN, {
      pauses: [
        { time: 900, duration: 82 },
        { time: 18, duration: 23 },
        { time: 30, duration: 0 },
      ],
    });

    expect(pauseMetrics(match)).toEqual({
      applies: true,
      value: {
        pauses: [
          { time: 18, seconds: 23 },
          { time: 900, seconds: 82 },
        ],
        totalSeconds: 105,
      },
    });
    expect(pauseMetrics(buildMatch(TEN))).toMatchObject({ applies: false });
  });

  it('runs each disconnect to the next reconnect or the end, and counts only game time', () => {
    const match = buildMatch([
      {
        connection_log: [
          { time: -108, event: 'disconnect' },
          { time: -78, event: 'reconnect' },
          { time: 900, event: 'reconnect' },
          { time: 1000, event: 'disconnect' },
          { time: 1090, event: 'reconnect' },
          { time: 1700, event: 'disconnect' },
        ],
      },
      ...TEN.slice(1),
    ]);
    const player = match.players[0];
    if (player === undefined) throw new Error('no player');

    expect(connectionMetrics(player, 1800)).toEqual({
      applies: true,
      value: {
        disconnects: [
          { from: -108, to: -78 },
          { from: 1000, to: 1090 },
          { from: 1700, to: null },
        ],
        secondsDisconnected: 190,
      },
    });
    expect(buybackTimes(player)).toMatchObject({ applies: false });
  });

  it('gives the buyback times in order', () => {
    const match = buildMatch([{ buyback_log: [{ time: 2655 }, { time: 2088 }] }, ...TEN.slice(1)]);
    const player = match.players[0];
    if (player === undefined) throw new Error('no player');

    expect(buybackTimes(player)).toEqual({ applies: true, value: [2088, 2655] });
  });
});

describe('runeMetrics', () => {
  it('names the rune types from both key forms and leaves an unknown code unnamed', () => {
    const match = buildMatch([
      {
        runes_log: [
          { time: 0, key: '5' },
          { time: 420, key: 8 },
          { time: 600, key: '12' },
        ],
      },
      ...TEN.slice(1),
    ]);
    const player = match.players[0];
    if (player === undefined) throw new Error('no player');

    expect(runeMetrics(player)).toEqual({
      applies: true,
      value: {
        pickups: [
          { time: 0, code: 5, name: 'Bounty' },
          { time: 420, code: 8, name: 'Wisdom' },
          { time: 600, code: 12, name: null },
        ],
      },
    });
  });
});

describe('damageTakenMetrics', () => {
  it('splits the damage by source: enemy and allied heroes, itself, buildings, creeps, bosses', () => {
    const match = buildMatch([
      {
        damage_taken: {
          npc_dota_hero_drow_ranger: 3000,
          npc_dota_hero_juggernaut: 1000,
          npc_dota_hero_axe: 50,
          npc_dota_hero_antimage: 400,
          npc_dota_badguys_tower1_mid: 500,
          dota_fountain: 20,
          npc_dota_creep_badguys_melee: 300,
          npc_dota_badguys_siege: 30,
          npc_dota_neutral_satyr_hellcaller: 200,
          npc_dota_roshan: 100,
          npc_dota_miniboss: 10,
          npc_dota_lone_druid_bear1: 70,
          dota_unknown: 5,
        },
      },
      ...TEN.slice(1),
    ]);
    const player = match.players[0];
    if (player === undefined) throw new Error('no player');
    const block = damageTakenMetrics(player, match, TEST_CONSTANTS);
    if (!block.applies) throw new Error(block.reason);

    expect(block.value).toEqual({
      total: 5685,
      enemyHeroes: 4000,
      alliedHeroes: 50,
      self: 400,
      buildings: 520,
      laneCreeps: 330,
      neutrals: 200,
      bosses: 110,
      other: 75,
      byEnemyHero: [
        { playerSlot: 128, heroName: 'Drow Ranger', amount: 3000 },
        { playerSlot: 130, heroName: 'Juggernaut', amount: 1000 },
      ],
    });
  });
});

describe('the map', () => {
  it('uses OpenDota’s 7.40 image for 7.40 to 7.42a only', () => {
    expect(mapImage('7.41d')).toEqual({
      applies: true,
      value: {
        url: 'https://cdn.jsdelivr.net/gh/odota/web@a076d88a9aa6ea2485c3758df24735c8be29aacc/public/assets/images/dota2/map/detailed_740.jpg',
        patch: '7.40',
      },
    });
    expect(mapImage('7.40')).toMatchObject({ applies: true });
    expect(mapImage('7.42a')).toMatchObject({ applies: true });
    expect(mapImage('7.42b')).toEqual({
      applies: false,
      reason: 'no map image has been checked for patch 7.42b',
    });
    expect(mapImage('7.39d')).toMatchObject({ applies: false });
    expect(mapImage('7.23e')).toMatchObject({ applies: false });
    expect(mapImage(null)).toMatchObject({ applies: false });
  });

  it('pairs each ward with its end: run out at its full time, destroyed sooner, or not logged', () => {
    const match = buildMatch(
      [
        {
          obs_log: [
            { time: 100, x: 100.5, y: 90.2, ehandle: 1 },
            { time: 200, x: 120, y: 130, ehandle: 2 },
            { time: 300, x: 80, y: 80, ehandle: 3 },
            { time: 1700, x: 90, y: 90, ehandle: 4 },
          ],
          obs_left_log: [
            { time: 460, ehandle: 1, attackername: 'npc_dota_hero_antimage' },
            { time: 250, ehandle: 2, attackername: 'npc_dota_hero_drow_ranger' },
          ],
          sen_log: [{ time: 50, x: 110, y: 110, ehandle: 9 }],
          sen_left_log: [{ time: 470, ehandle: 9, attackername: 'npc_dota_hero_antimage' }],
        },
        ...TEN.slice(1),
      ],
      { duration: 1800 },
    );
    const block = wardMetrics(match, '7.41d');
    if (!block.applies) throw new Error(block.reason);

    expect(block.value.wards.map((w) => [w.kind, w.placed, w.removed, w.ended])).toEqual([
      ['sentry', 50, 470, 'expired'],
      ['observer', 100, 460, 'expired'],
      ['observer', 200, 250, 'destroyed'],
      ['observer', 300, 660, 'not logged'],
      ['observer', 1700, 1800, 'game end'],
    ]);
    expect(wardMetrics(match, '7.23e')).toMatchObject({ applies: false });
  });

  it('lists the lane position cells with the samples in all', () => {
    const match = buildMatch([
      { lane_pos: { '76': { '76': 30, '77': 2 }, '85': { '153': 29 } } },
      ...TEN.slice(1),
    ]);
    const player = match.players[0];
    if (player === undefined) throw new Error('no player');

    expect(lanePositions(player)).toEqual({
      applies: true,
      value: {
        cells: [
          { x: 76, y: 76, count: 30 },
          { x: 76, y: 77, count: 2 },
          { x: 85, y: 153, count: 29 },
        ],
        samples: 61,
      },
    });
  });
});
