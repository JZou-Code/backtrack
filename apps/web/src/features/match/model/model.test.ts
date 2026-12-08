import { describe, expect, it } from 'vitest';
import { BASIC, FULL, ROAMING } from '../fixtures/index.ts';
import { pickPlayer, rawText } from './radar.ts';
import {
  benchmarkRows,
  benchmarkValue,
  chartEvents,
  chooseSlot,
  defaultPlayerSlot,
  keyMoments,
  laneReport,
} from './index.ts';

describe('keyMoments', () => {
  it('states the leads, the swing and the fight with the largest gold difference, in time order', () => {
    expect(keyMoments(FULL.metrics)).toEqual([
      {
        id: 'lead-dire',
        time: 1140,
        text: "Dire's largest lead: 9,437 net worth at 19:00. That was 14% of both teams' gold, and Radiant still won.",
      },
      {
        id: 'swing',
        time: 2100,
        text: 'Largest change within 5 minutes: 9,868 toward Radiant, from 35:00 to 38:00.',
      },
      {
        id: 'fight',
        time: 2206,
        text: 'Teamfight at 36:46 with the largest gold difference: Radiant gained 7,987 more. Deaths: Radiant 1, Dire 5.',
      },
      {
        id: 'lead-radiant',
        time: 2640,
        text: "Radiant's largest lead: 14,246 net worth at 44:00.",
      },
    ]);
  });

  it('has no moments without the lead', () => {
    expect(keyMoments(BASIC.metrics)).toEqual([]);
  });
});

describe('chartEvents', () => {
  const events = chartEvents(FULL.metrics);

  it('marks every fight, tower, Roshan kill and first blood, in time order', () => {
    expect(events.filter((e) => e.kind === 'teamfight')).toHaveLength(8);
    expect(events.filter((e) => e.kind === 'tower')).toHaveLength(18);
    expect(events.filter((e) => e.kind === 'roshan').map((e) => [e.side, e.time])).toEqual([
      ['dire', 1182],
      ['radiant', 1981],
    ]);
    expect(events.map((e) => e.time)).toEqual([...events.map((e) => e.time)].sort((a, b) => a - b));
  });

  it('credits a tower to the side that did not lose it, and names it', () => {
    expect(events.find((e) => e.id === 'tower-radiant-0')).toMatchObject({
      side: 'dire',
      time: 675,
      title: 'Radiant lost a tower at 11:15',
      facts: ['Tier 1 bottom tower'],
    });
  });

  it('credits a fight to the side that gained more gold, and sizes it by deaths', () => {
    expect(events.find((e) => e.id === 'fight-0')).toEqual({
      id: 'fight-0',
      kind: 'teamfight',
      side: 'dire',
      time: 294,
      deaths: 3,
      title: 'Teamfight 4:54 to 5:37',
      token: 'fight-0',
      facts: [
        'Deaths: Radiant 2, Dire 1',
        'Gold gained: Radiant +867, Dire +1,014',
        'Dire gained 147 more gold',
      ],
    });
  });

  it('names the players of first blood', () => {
    expect(events[0]).toMatchObject({
      kind: 'first_blood',
      side: 'radiant',
      time: -22,
      facts: ['Outworld Devourer killed Centaur Warrunner'],
    });
  });

  it('leaves an even fight with no gold data to neither side', () => {
    const metrics = {
      ...FULL.metrics,
      objectives: { applies: false as const, reason: 'x' },
      teamfights: {
        applies: true as const,
        value: {
          count: 1,
          fights: [{ start: 60, end: 90, deaths: { radiant: 1, dire: 1 }, gold: null, xp: null }],
        },
      },
    };

    const events = chartEvents(metrics);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      side: null,
      facts: ['Deaths: Radiant 1, Dire 1', 'Gold gained: not in the data'],
    });
  });
});

describe('laneReport', () => {
  it('pairs each lane by net worth rank with the differences at 10:00, Radiant minus Dire', () => {
    const { cards, offLane } = laneReport(FULL.metrics);

    expect(cards.map((card) => card.name)).toEqual(['Top', 'Middle', 'Bottom']);
    const top = cards[0];
    expect(
      top?.rows.map((row) => [row.radiant?.heroName, row.dire?.heroName, row.diff?.gold]),
    ).toEqual([
      ['Wraith King', 'Shadow Fiend', -1628],
      ['Lion', 'Phoenix', 939],
    ]);
    expect(top?.totals).toEqual({
      radiant: { gold: 5632, xp: 5239 },
      dire: { gold: 6321, xp: 6252 },
    });
    expect(offLane).toEqual([]);
  });

  it('lists roaming players apart and gives an unpaired player its reason', () => {
    const { cards, offLane } = laneReport(ROAMING.metrics);

    expect(offLane.map(({ player, reason }) => [player.heroName, reason])).toEqual([
      ['Mirana', 'roaming'],
      ['Bounty Hunter', 'roaming'],
      ['Dazzle', 'roaming'],
    ]);
    const middle = cards.find((card) => card.name === 'Middle');
    expect(middle?.rows[1]).toMatchObject({
      radiant: { heroName: 'Muerta', side: 'radiant' },
      dire: null,
      diff: null,
      reason: 'no enemy at net worth rank 2 in the lane',
    });
  });
});

describe('players', () => {
  it("picks the winning side's richest player by default", () => {
    expect(defaultPlayerSlot(FULL.match)).toBe(1);
  });

  it('takes the slot in the address when the match has it', () => {
    expect(chooseSlot('128', FULL.match)).toBe(128);
    expect(chooseSlot('7', FULL.match)).toBe(1);
    expect(chooseSlot('abc', FULL.match)).toBe(1);
    expect(chooseSlot(null, FULL.match)).toBe(1);
  });
});

describe('benchmarks', () => {
  it('lists the benchmarks in a fixed order and leaves deaths and denies off', () => {
    const player = FULL.metrics.players[1];
    if (player === undefined || !player.benchmarks.applies) throw new Error('no benchmarks');

    expect(benchmarkRows(player.benchmarks.value).map((row) => row.key)).toEqual([
      'gold_per_min',
      'xp_per_min',
      'last_hits_per_min',
      'kills_per_min',
      'assists_per_min',
      'hero_damage_per_min',
      'hero_healing_per_min',
      'tower_damage',
    ]);
  });

  it('writes values plainly', () => {
    expect(benchmarkValue(862)).toBe('862');
    expect(benchmarkValue(18826.4)).toBe('18,826');
    expect(benchmarkValue(0.2857)).toBe('0.29');
    expect(benchmarkValue(null)).toBe('unknown');
  });
});

describe('rawText and pickPlayer', () => {
  const radar = FULL.metrics.radar.applies ? FULL.metrics.radar.value : null;
  if (radar === null) throw new Error('the fixture has no radar');
  const lion = radar.players.find((player) => player.heroName === 'Lion');
  if (lion === undefined) throw new Error('no Lion');

  it('says each raw value in words, with one stack or ward in the singular', () => {
    expect(rawText('fight', lion)).toBe('61% of team kills');
    expect(rawText('survival', lion)).toBe('16 deaths');
    expect(
      rawText('support', {
        ...lion,
        support: { healing: 0, wardsPlaced: 1, campsStacked: 1, stunSeconds: 2.4 },
      }),
    ).toBe('0 healing, 1 ward, 1 stack, 2 s of stuns');
  });

  it('keeps a chosen player only on its own side', () => {
    expect(pickPlayer(radar, 'radiant', 1)?.heroName).toBe('Phantom Lancer');
    expect(pickPlayer(radar, 'radiant', 128)?.heroName).toBe('Phantom Lancer');
    expect(pickPlayer(radar, 'dire', 132)?.heroName).toBe('Rubick');
  });
});
