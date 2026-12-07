import { describe, expect, it } from 'vitest';
import { EMPTY_CONSTANTS, heroName, parseGameConstants } from './game-constants.ts';
import { gameModeName, isStandardGameMode } from './game-modes.ts';
import { basicMetrics, benchmarkMetrics, goldXpMetrics, playerSeries } from './player-basic.ts';
import { atMinute, missingSeries, seriesAt } from './series.ts';
import { buildMatch, linear, TEST_CONSTANTS } from './test-match.ts';

const one = (player: Record<string, unknown>, overrides: Record<string, unknown> = {}) => {
  const [p] = buildMatch([player], overrides).players;
  if (p === undefined) throw new Error('no player');
  return p;
};

describe('series', () => {
  it('reads index n as minute n', () => {
    expect(atMinute([0, 10, 20], 1)).toBe(10);
    expect(atMinute([0, 10, 20], 3)).toBeNull();
    expect(atMinute(null, 0)).toBeNull();
  });

  it('names the series that are missing', () => {
    expect(missingSeries({ gold_t: [1], xp_t: null, lh_t: undefined })).toBe(
      'series missing: xp_t, lh_t',
    );
    expect(missingSeries({ gold_t: [1] })).toBeNull();
  });

  it('gives values at a minute or the reason', () => {
    expect(seriesAt({ a: [1, 2], b: [3, 4] }, 1)).toEqual({ applies: true, value: { a: 2, b: 4 } });
    expect(seriesAt({ a: [1, 2] }, 5)).toEqual({
      applies: false,
      reason: 'the match ended before 5:00',
    });
    expect(seriesAt({ a: null }, 0)).toEqual({ applies: false, reason: 'series missing: a' });
  });
});

describe('basicMetrics', () => {
  it('copies the totals and names the items', () => {
    const player = one({
      kills: 3,
      deaths: 4,
      assists: 5,
      last_hits: 100,
      denies: 7,
      gold_per_min: 500,
      xp_per_min: 600,
      net_worth: 12000,
      level: 20,
      rank_tier: 73,
      account_id: 123,
      item_0: 1,
      item_1: 0,
      item_2: 9,
      item_3: 999,
      backpack_0: 13,
      item_neutral: 16,
    });

    expect(basicMetrics(player, TEST_CONSTANTS)).toEqual({
      kills: 3,
      deaths: 4,
      assists: 5,
      lastHits: 100,
      denies: 7,
      goldPerMin: 500,
      xpPerMin: 600,
      netWorth: 12000,
      level: 20,
      items: [
        { id: 1, key: 'blink', name: 'Blink Dagger' },
        { id: 9, key: 'black_king_bar', name: 'Black King Bar' },
        { id: 999, key: null, name: 'item 999' },
      ],
      backpack: [{ id: 13, key: 'tango', name: 'Tango' }],
      neutralItem: { id: 16, key: 'psychic_headband', name: 'Psychic Headband' },
      rankTier: 73,
      accountPublic: true,
    });
  });

  it.each([
    [null, false],
    [4294967295, false],
    [undefined, false],
    [42, true],
  ])('reads account id %s as public: %s', (accountId, isPublic) => {
    const player = one(accountId === undefined ? {} : { account_id: accountId });

    expect(basicMetrics(player, TEST_CONSTANTS).accountPublic).toBe(isPublic);
  });

  it('gives no rank tier and no neutral item when there are none', () => {
    const basic = basicMetrics(one({ item_neutral: 0 }), EMPTY_CONSTANTS);

    expect(basic.rankTier).toBeNull();
    expect(basic.neutralItem).toBeNull();
    expect(basic.items).toEqual([]);
  });
});

describe('goldXpMetrics', () => {
  it('reads gold and xp at 10, 20 and 30 minutes', () => {
    const player = one({ gold_t: linear(100), xp_t: linear(200) });

    expect(goldXpMetrics(player)).toEqual({
      applies: true,
      value: [
        { minute: 10, value: { applies: true, value: { gold: 1000, xp: 2000 } } },
        { minute: 20, value: { applies: true, value: { gold: 2000, xp: 4000 } } },
        { minute: 30, value: { applies: true, value: { gold: 3000, xp: 6000 } } },
      ],
    });
  });

  it('marks a minute the match did not reach', () => {
    const result = goldXpMetrics(one({ gold_t: linear(100, 25), xp_t: linear(200, 25) }));

    expect(result.applies && result.value[2]).toEqual({
      minute: 30,
      value: { applies: false, reason: 'the match ended before 30:00' },
    });
  });

  it('says which series is missing', () => {
    expect(goldXpMetrics(one({ gold_t: linear(100) }))).toEqual({
      applies: false,
      reason: 'series missing: xp_t',
    });
  });
});

describe('playerSeries', () => {
  it('keeps the whole gold and xp series', () => {
    const [player] = buildMatch([{ gold_t: [0, 300, 700], xp_t: [0, 250, 600] }]).players;
    if (player === undefined) throw new Error('no player');

    expect(playerSeries(player)).toEqual({
      applies: true,
      value: { gold: [0, 300, 700], xp: [0, 250, 600] },
    });
  });

  it('says which series is missing', () => {
    const [player] = buildMatch([{ gold_t: [0, 300] }]).players;
    if (player === undefined) throw new Error('no player');

    expect(playerSeries(player)).toEqual({ applies: false, reason: 'series missing: xp_t' });
  });
});

describe('benchmarkMetrics', () => {
  it('passes the raw value and percentile through', () => {
    const player = one({
      benchmarks: { gold_per_min: { raw: 375, pct: 0.75 }, tower_damage: { raw: 208 } },
    });

    expect(benchmarkMetrics(player)).toEqual({
      applies: true,
      value: {
        gold_per_min: { raw: 375, pct: 0.75 },
        tower_damage: { raw: 208, pct: null },
      },
    });
  });

  it('says when there are none', () => {
    expect(benchmarkMetrics(one({}))).toEqual({
      applies: false,
      reason: 'no benchmarks in the data',
    });
  });
});

describe('game constants and modes', () => {
  it('names a hero or falls back to its id', () => {
    expect(heroName(TEST_CONSTANTS, 2)).toBe('Axe');
    expect(heroName(TEST_CONSTANTS, 999)).toBe('hero 999');
  });

  it('reads the image paths of heroes and items, and none when they are missing or odd', () => {
    const constants = parseGameConstants(
      '7.42a',
      {
        '26': {
          id: 26,
          name: 'npc_dota_hero_lion',
          img: '/heroes/lion.png?',
          icon: '/icons/lion.png?',
        },
        '27': { id: 27, name: 'npc_dota_hero_shadow_shaman', img: 5 },
      },
      { blink: { id: 1, img: '/items/blink.png?t=1' }, tango: { id: 44 } },
    );

    expect(constants.heroesById.get(26)).toMatchObject({
      img: '/heroes/lion.png?',
      icon: '/icons/lion.png?',
    });
    expect(constants.heroesById.get(27)).toMatchObject({ img: null, icon: null });
    expect(constants.itemsByKey.get('blink')?.img).toBe('/items/blink.png?t=1');
    expect(constants.itemsByKey.get('tango')?.img).toBeNull();
  });

  it('reads components that are null or missing as none', () => {
    const constants = parseGameConstants('7.42a', {}, { a: { id: 1, cost: 5, components: 'odd' } });

    expect(constants.itemsByKey.get('a')).toEqual({
      id: 1,
      key: 'a',
      name: 'a',
      cost: 5,
      qual: null,
      components: [],
      img: null,
      hasAbility: false,
    });
  });

  it('marks the items other items are built from, and the items with an ability', () => {
    const constants = parseGameConstants(
      '7.42a',
      {},
      {
        relic: { id: 1, cost: 3400 },
        rapier: { id: 2, cost: 5900, components: ['relic'], abilities: [{ title: 'x' }] },
      },
    );

    expect([...constants.componentKeys]).toEqual(['relic']);
    expect(constants.itemsByKey.get('relic')?.hasAbility).toBe(false);
    expect(constants.itemsByKey.get('rapier')?.hasAbility).toBe(true);
  });

  it('names ability ids through ability_ids and abilities, skipping what does not line up', () => {
    const constants = parseGameConstants(
      '7.42a',
      {},
      {},
      { '5003': 'antimage_mana_break', '5004': 'antimage_blink', x: 'odd', '5005': 'gone' },
      { antimage_mana_break: { dname: 'Mana Break' }, antimage_blink: { dname: 'Blink' } },
    );

    expect([...constants.abilityNames]).toEqual([
      [5003, 'Mana Break'],
      [5004, 'Blink'],
    ]);
  });

  it.each([
    [22, true, 'ranked all pick'],
    [2, true, 'captains mode'],
    [23, false, 'turbo'],
    [19, false, 'event'],
    [99, false, 'game mode 99'],
  ])('game mode %i is standard: %s (%s)', (id, standard, name) => {
    expect(isStandardGameMode(id)).toBe(standard);
    expect(gameModeName(id)).toBe(name);
  });
});
