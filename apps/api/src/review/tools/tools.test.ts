import { describe, expect, it } from 'vitest';
import { reviewFixture, toolDataFixture } from '../../test-support/index.ts';
import { notesInForce, resolveEvidence } from '../check.ts';
import { EMPTY_CONSTANTS } from '../../metrics/index.ts';
import { fixtureMatch } from '../../test-support/index.ts';
import {
  matchFacts,
  runTool,
  TOOL_NAMES,
  toolMatchSchema,
  toolSpecs,
  type ToolData,
} from './index.ts';

const data = toolDataFixture();
const context = {
  metrics: data.metrics,
  notes: notesInForce(data.changes),
  facts: matchFacts(data),
};

function ok(name: string, input: unknown, on: ToolData = data) {
  const ran = runTool(name, input, on);
  if (!ran.ok) throw new Error(ran.content);
  return { ...ran, result: JSON.parse(ran.content) as Record<string, unknown> };
}

// One call to each tool, with inputs a model might send.
const CALLS: [string, unknown][] = [
  ['player_timeline', { player: 'wraith king', from_minute: 0, to_minute: 12 }],
  ['item_purchases', { player: 2 }],
  ['deaths', { player: 'WK' }],
  ['teamfights', { from_minute: 30, to_minute: 40 }],
  ['teamfights', { index: 3 }],
  ['objectives', {}],
  ['lane_result', { player: 'Wraith King' }],
  ['lane_result', { lane: 'middle' }],
  ['abilities_and_damage', { player: 2 }],
  ['vision', { player: 'lion' }],
  ['vision', { side: 'dire' }],
  ['patch_notes', { hero: 'Wraith King' }],
  ['game_values', { item: 'Armlet of Mordiggian' }],
  ['compare_players', { players: [2, 'centaur'], stats: ['net_worth', 'hero_damage', 'deaths'] }],
  ['income_sources', { player: 2 }],
];

describe('the tools on 8855104859', () => {
  it('are fifteen, each with a description and an object input schema', () => {
    expect(TOOL_NAMES).toHaveLength(15);
    for (const spec of toolSpecs()) {
      expect(spec.description.length).toBeGreaterThan(40);
      expect(spec.inputSchema.type).toBe('object');
    }
  });

  it.each(CALLS)(
    '%s answers within the size cap, and every reference it returns resolves',
    (name, input) => {
      const ran = ok(name, input);

      expect(ran.resultChars).toBeLessThanOrEqual(8000);
      expect(ran.label.length).toBeGreaterThan(5);
      expect(
        ran.evidence.map((e) => resolveEvidence(e, context)).filter((r) => r !== null),
      ).toEqual([]);
    },
  );

  it('player_timeline sets the player beside the lane opponent', () => {
    const { result } = ok('player_timeline', { player: 2, from_minute: 10, to_minute: 10 });

    expect(result).toMatchObject({
      opponent: { hero: 'Shadow Fiend' },
      rows: [{ minute: 10, own: { gold: 2686, lastHits: 21 } }],
    });
  });

  it('item_purchases gives costs from the 7.41f snapshot and marks the major items', () => {
    const { result, evidence } = ok('item_purchases', { player: 2, major_only: true });

    expect(result.constantsPatch).toBe('7.41f');
    expect(
      (result.purchases as { name: string; cost: number }[]).map((p) => [p.name, p.cost]),
    ).toEqual([
      ['Armlet of Mordiggian', 2500],
      ['Blink Dagger', 2250],
      ['Black King Bar', 4050],
      ["Aghanim's Scepter", 4200],
    ]);
    expect(evidence.map((e) => e.kind)).toEqual([
      'item_purchase',
      'item_purchase',
      'item_purchase',
      'item_purchase',
    ]);
  });

  it('deaths names the killers, places deaths in fights, and carries the kill log caveat', () => {
    const { result } = ok('deaths', { player: 2 });

    expect(result.scoreboardDeaths).toBe(12);
    expect(result.timesFound).toBe(17);
    expect((result.deaths as { killer: string }[])[0]).toMatchObject({
      time: '4:28',
      killer: 'Shadow Fiend',
    });
    expect(result.caveat).toContain('kills it came back from');
  });

  it('teamfights lists fights in a range and opens one in detail', () => {
    const list = ok('teamfights', { from_minute: 30, to_minute: 40 }).result;
    const detail = ok('teamfights', { index: 6 }).result;

    expect((list.teamfights as { index: number }[]).map((f) => f.index)).toEqual([5, 6]);
    expect(detail).toMatchObject({ index: 6, start: '36:46', deaths: { radiant: 1, dire: 5 } });
    expect((detail.players as unknown[]).length).toBeGreaterThan(0);
  });

  it('objectives covers towers, barracks, Roshan and the Aegis', () => {
    const { result, evidence } = ok('objectives', {});
    const text = JSON.stringify(result);

    expect(text).toContain('barracks');
    expect(text).toContain('picked up the Aegis');
    expect(text).toContain('killed Roshan');
    expect(new Set(evidence.map((e) => (e.kind === 'objective' ? e.objective : e.kind)))).toEqual(
      new Set(['first_blood', 'tower', 'roshan', 'barracks', 'aegis', 'tormentor']),
    );
  });

  it('abilities_and_damage names the skill order from the patch constants', () => {
    const { result } = ok('abilities_and_damage', { player: 2 });

    expect((result.skillOrder as { ability: string }[]).slice(0, 6).map((s) => s.ability)).toEqual([
      'Wraithfire Blast',
      'Mortal Strike',
      'Bone Guard',
      'Bone Guard',
      'Bone Guard',
      'Reincarnation',
    ]);
    expect((result.damageToEnemyHeroes as unknown[]).length).toBe(5);
  });

  it('vision tells expired wards from destroyed ones and counts those enemies destroyed', () => {
    const { result } = ok('vision', { player: 0 });
    const wards = result.wards as { ended: string }[];

    expect(result).toMatchObject({ observersPlaced: 6, sentriesPlaced: 13 });
    expect(wards[0]?.ended).toBe('expired');
    expect(wards.some((w) => w.ended.startsWith('destroyed by Phoenix'))).toBe(true);
    expect(result.destroyedByEnemies).toBe(
      wards.filter((w) => w.ended.startsWith('destroyed') && !w.ended.endsWith('an ally')).length,
    );
  });

  it('patch_notes quotes the notes in force and game_values names the snapshot patch', () => {
    const notes = ok('patch_notes', { item: 'black king bar' }).result;
    const values = ok('game_values', { item: 'armlet' }).result;

    expect(notes.notes).toEqual([
      {
        id: 27292,
        patch: '7.41b',
        about: 'Black King Bar',
        ability: null,
        text: 'Avatar now has a fixed duration and is not affected by buff duration amplification',
      },
      {
        id: 28751,
        patch: '7.41',
        about: 'Black King Bar',
        ability: null,
        text: 'Avatar duration changed from 9/8/7/6s to 9/8/7s',
      },
    ]);
    expect(values).toMatchObject({
      constantsPatch: '7.41f',
      matchPatch: '7.41d',
      item: { key: 'armlet', cost: 2500 },
    });
  });

  it('player_events lists buybacks, named runes and disconnects, with references the check accepts', () => {
    const king = runTool('player_events', { player: 'Wraith King' }, data);
    const devourer = runTool('player_events', { player: 'Outworld Devourer' }, data);
    if (!king.ok || !devourer.ok) throw new Error('the tool failed');
    const kingResult = JSON.parse(king.content) as { buybacks: string[]; runes: unknown[] };
    const runes = (JSON.parse(devourer.content) as { runes: { time: string; rune: string }[] })
      .runes;

    expect(kingResult.buybacks).toEqual(['34:48', '43:31']);
    expect(kingResult.runes).toEqual([]);
    expect(runes).toHaveLength(8);
    expect(runes.every((r) => !r.rune.startsWith('rune type'))).toBe(true);
    expect(king.evidence.map((e) => e.label)).toEqual([
      'Wraith King buyback 34:48',
      'Wraith King buyback 43:31',
    ]);
    const facts = matchFacts(data);
    for (const evidence of [...king.evidence, ...devourer.evidence]) {
      expect(resolveEvidence(evidence, { metrics: data.metrics, notes: [], facts })).toBeNull();
    }
  });

  it('damage_taken splits the damage by source and keeps Armlet apart as its own', () => {
    const ran = runTool('damage_taken', { player: 2 }, data);
    const result = JSON.parse(ran.content) as {
      total: number;
      bySource: Record<string, number>;
      byEnemyHero: { hero: string; amount: number }[];
      fromHeroesByAbilityOrItem: { source: string }[];
    };

    expect(result.total).toBe(87148);
    expect(result.bySource.self).toBe(37197);
    expect(result.bySource.enemyHeroes).toBe(38256);
    expect(Object.values(result.bySource).reduce((a, b) => a + b, 0)).toBe(87148);
    expect(result.byEnemyHero[0]?.hero).toBe('Shadow Fiend');
    expect(result.fromHeroesByAbilityOrItem.some((r) => r.source === 'attacks and other')).toBe(
      true,
    );
    if (!ran.ok) throw new Error('the tool failed');
    expect(ran.evidence.map((e) => e.label)).toContain('Wraith King damage taken from itself');
  });

  it('actions_and_targets names the order types and the heroes abilities were used on', () => {
    const ran = runTool('actions_and_targets', { player: 'Lion' }, data);
    const result = JSON.parse(ran.content) as {
      actionsPerMinute: number;
      commonOrders: { order: string; count: number }[];
      abilityTargets: { ability: string; targets: { hero: string; count: number }[] }[];
    };

    expect(result.actionsPerMinute).toBe(130);
    expect(result.commonOrders[0]).toEqual({ order: 'move to a position', count: 5007 });
    expect(result.abilityTargets.map((a) => a.ability)).toContain('Mana Drain');
    expect(result.abilityTargets.flatMap((a) => a.targets.map((t) => t.hero))).toContain(
      'Shadow Fiend',
    );
    if (!ran.ok) throw new Error('the tool failed');
    expect(ran.evidence).toEqual([{ kind: 'actions', playerSlot: 0, label: 'Lion actions' }]);
  });

  it('income_sources maps the codes OpenDota names and shows the others by number', () => {
    const { result } = ok('income_sources', { player: 2, measure: 'gold' });
    const gold = result.gold as { code: string; reason: string }[];

    expect(gold.find((g) => g.code === '13')?.reason).toBe('Creep');
    expect(gold.find((g) => g.code === '6')?.reason).toBe('code 6 (OpenDota gives it no name)');
    expect(result.xp).toBeNull();
  });

  it('resolves players leniently and lists the choices when it cannot', () => {
    expect(ok('deaths', { player: 'outworld' }).label).toBe('deaths of Outworld Devourer');
    expect(ok('deaths', { player: 'skeleton_king' }).label).toBe('deaths of Wraith King');
    expect(ok('deaths', { player: '128' }).label).toBe('deaths of Shadow Fiend');

    const missing = runTool('deaths', { player: 'pudge' }, data);
    expect(missing.ok).toBe(false);
    expect(missing.content).toContain('2 Wraith King (Radiant)');
  });

  it('answers an unknown tool or a bad input with text the model can act on', () => {
    expect(runTool('nope', {}, data)).toMatchObject({
      ok: false,
      content: expect.stringContaining('The tools are: player_timeline') as string,
    });
    expect(runTool('teamfights', { index: 'x' }, data)).toMatchObject({
      ok: false,
      content: expect.stringContaining('Invalid input for teamfights: index') as string,
    });
    expect(runTool('teamfights', { index: 99 }, data)).toMatchObject({
      ok: false,
      content: expect.stringContaining('there is no teamfight 99') as string,
    });
    expect(
      runTool('compare_players', { players: [2, 'Wraith King'], stats: ['kills'] }, data),
    ).toMatchObject({
      ok: false,
      content: expect.stringContaining('name two different players') as string,
    });
  });

  it('never passes on player names, account ids or the chat', () => {
    const text = CALLS.map(([name, input]) => runTool(name, input, data).content).join('\n');

    expect(text).not.toMatch(/personaname|account_id|"chat"/);
  });
});

describe('the tools on 9124853730, without its constants', () => {
  const { metrics, changes } = reviewFixture('9124853730');
  const bare: ToolData = {
    match: toolMatchSchema.parse(fixtureMatch('match-parsed.json')),
    metrics,
    changes,
    constants: EMPTY_CONSTANTS,
    values: null,
    matchPatch: '7.42a',
    constantsPatch: null,
  };

  it.each(CALLS.filter(([name]) => name !== 'game_values'))('%s still answers', (name, input) => {
    const ran = runTool(name, input, bare);

    // The fixture is cut short: it keeps only some of its teamfights.
    expect(ran.ok || /^(no player|there is no teamfight)/.test(ran.content)).toBe(true);
  });

  it('game_values says no snapshot is stored', () => {
    expect(ok('game_values', { item: 'blink' }, bare).result).toEqual({
      notAvailable: 'no constants snapshot is stored',
    });
  });
});
