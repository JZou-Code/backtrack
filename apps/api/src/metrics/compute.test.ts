import { describe, expect, it } from 'vitest';
import { fixtureMatch } from '../test-support/index.ts';
import { computeMatchMetrics } from './compute.ts';
import { clock, formatMatchMetrics, number } from './format.ts';
import { EMPTY_CONSTANTS } from './game-constants.ts';
import { buildMatch, linear, TEST_CONSTANTS } from './test-match.ts';
import { METRICS_VERSION, type MatchMetrics, type PlayerMetrics } from './types.ts';

function standardPlayer(index: number) {
  return {
    lane: [1, 2, 3, 1, 3, 3, 2, 1, 3, 1][index],
    lh_t: linear(index + 1),
    dn_t: linear(1),
    gold_t: linear(100 + index),
    xp_t: linear(200 + index),
    purchase_log: [{ time: 600 + index, key: 'blink' }],
    deaths_log: [],
    benchmarks: { gold_per_min: { raw: 500, pct: 0.5 } },
  };
}

function standardMatch(changes: Record<number, Record<string, unknown>> = {}, overrides = {}) {
  return buildMatch(
    Array.from({ length: 10 }, (_, index) => ({ ...standardPlayer(index), ...changes[index] })),
    {
      radiant_gold_adv: linear(100),
      radiant_xp_adv: linear(-50),
      teamfights: [],
      objectives: [],
      ...overrides,
    },
  );
}

const blocks = (player: PlayerMetrics) => [
  player.laning,
  player.benchmarks,
  player.itemTimings,
  player.deaths,
  player.goldXp,
];

const teamBlocks = (metrics: MatchMetrics) => [
  metrics.netWorthLead,
  metrics.xpLead,
  metrics.teamfights,
  metrics.objectives,
];

describe('computeMatchMetrics', () => {
  it('computes every block of a parsed 10-player standard match', () => {
    const metrics = computeMatchMetrics(standardMatch(), TEST_CONSTANTS);

    expect(metrics).toMatchObject({
      metricsVersion: METRICS_VERSION,
      matchId: 1,
      constantsPatch: '7.42a',
      gameMode: { id: 22, name: 'ranked all pick' },
      parsed: true,
      playerCount: 10,
      scope: { applies: true, value: 'full' },
    });
    for (const player of metrics.players) {
      expect(blocks(player).every((block) => block.applies)).toBe(true);
    }
    expect(teamBlocks(metrics).every((block) => block.applies)).toBe(true);
    expect(metrics.players.map((p) => p.side)).toEqual([
      ...Array<string>(5).fill('radiant'),
      ...Array<string>(5).fill('dire'),
    ]);
  });

  it('gives only the basic block for an unparsed match, with the reason', () => {
    const metrics = computeMatchMetrics(fixtureMatch('match-unparsed.json'), TEST_CONSTANTS);

    expect(metrics.parsed).toBe(false);
    expect(metrics.scope).toEqual({ applies: false, reason: 'match not parsed' });
    for (const player of metrics.players) {
      expect(player.basic.kills).toBeGreaterThanOrEqual(0);
      for (const block of blocks(player)) {
        expect(block).toEqual({ applies: false, reason: 'match not parsed' });
      }
    }
    for (const block of teamBlocks(metrics)) {
      expect(block).toEqual({ applies: false, reason: 'match not parsed' });
    }
  });

  it('gives only the basic block for a 4-player event game', () => {
    const match = buildMatch([{}, {}, {}, {}], { game_mode: 19, lobby_type: 12 });

    const metrics = computeMatchMetrics(match, TEST_CONSTANTS);

    expect(metrics.scope).toEqual({ applies: false, reason: 'not a standard 5v5: 4 players' });
    expect(metrics.players).toHaveLength(4);
    expect(metrics.players[0]?.laning).toEqual({
      applies: false,
      reason: 'not a standard 5v5: 4 players',
    });
  });

  it('gives only the basic block for a 10-player turbo game', () => {
    const metrics = computeMatchMetrics(standardMatch({}, { game_mode: 23 }), TEST_CONSTANTS);

    expect(metrics.scope).toEqual({
      applies: false,
      reason: 'not a standard 5v5: game mode 23 (turbo)',
    });
  });

  it('gives only the basic block for the 2-player parsed fixture', () => {
    const metrics = computeMatchMetrics(fixtureMatch('match-parsed.json'), TEST_CONSTANTS);

    expect(metrics.scope).toEqual({ applies: false, reason: 'not a standard 5v5: 2 players' });
    expect(metrics.players[0]?.basic).toMatchObject({ kills: 8, deaths: 6, assists: 14 });
  });

  it('keeps the other players whole when one player misses a series', () => {
    const metrics = computeMatchMetrics(standardMatch({ 0: { xp_t: null } }), TEST_CONSTANTS);
    const [missing, other] = metrics.players;

    expect(missing?.goldXp).toEqual({ applies: false, reason: 'series missing: xp_t' });
    expect(missing?.laning).toEqual({ applies: false, reason: 'series missing: xp_t' });
    expect(missing?.itemTimings.applies).toBe(true);
    expect(other !== undefined && blocks(other).every((block) => block.applies)).toBe(true);
  });

  it('names no constants patch when no constants are stored', () => {
    const metrics = computeMatchMetrics(standardMatch(), EMPTY_CONSTANTS);

    expect(metrics.constantsPatch).toBeNull();
    expect(metrics.players[0]?.heroName).toBe('hero 1');
    expect(metrics.players[0]?.itemTimings).toEqual({
      applies: false,
      reason: 'no items constants stored',
    });
  });

  it('gives the same metrics for the same input', () => {
    expect(computeMatchMetrics(standardMatch(), TEST_CONSTANTS)).toEqual(
      computeMatchMetrics(standardMatch(), TEST_CONSTANTS),
    );
  });

  it('stays plain data that survives JSON', () => {
    const metrics = computeMatchMetrics(standardMatch(), TEST_CONSTANTS);

    expect(JSON.parse(JSON.stringify(metrics))).toEqual(metrics);
  });
});

describe('format', () => {
  it.each([
    [0, '0:00'],
    [59, '0:59'],
    [600, '10:00'],
    [2666, '44:26'],
    [-22, '-0:22'],
    [-89, '-1:29'],
  ])('writes %i seconds as %s', (seconds, text) => {
    expect(clock(seconds)).toBe(text);
  });

  it.each([
    [0, '0'],
    [999, '999'],
    [14246, '14,246'],
    [-9437, '-9,437'],
    [1234567, '1,234,567'],
  ])('writes %i as %s', (value, text) => {
    expect(number(value)).toBe(text);
  });

  it('prints the match, the teams and every player', () => {
    const text = formatMatchMetrics(computeMatchMetrics(standardMatch(), TEST_CONSTANTS));

    expect(text).toContain('Match 1');
    expect(text).toContain('ranked all pick, 30:00, Radiant won, parsed, 10 players');
    expect(text).toContain('Times are game time as m:ss; 0:00 is the horn');
    expect(text).toContain('largest Radiant lead: 3,000 at 30:00');
    expect(text).toContain('\nRadiant\n  Anti-Mage (slot 0)');
    expect(text).toContain('\nDire\n  Drow Ranger (slot 128)');
    expect(text).toContain('major items: Blink Dagger (2,250) 10:00');
  });

  it('prints the reason when blocks do not apply', () => {
    const text = formatMatchMetrics(
      computeMatchMetrics(fixtureMatch('match-unparsed.json'), TEST_CONSTANTS),
    );

    expect(text).toContain('Scope: not applicable (match not parsed)');
    expect(text).toContain('laning: not applicable (match not parsed)');
  });
});
