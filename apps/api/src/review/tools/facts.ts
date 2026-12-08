import type { Evidence } from '@backtrack/shared';
import { sideOfSlot, type ToolData } from './data.ts';

// The facts cite-only evidence can point at, read from the match data the tools read. The
// citation check resolves those kinds against these sets.
export interface MatchFacts {
  wards: ReadonlySet<string>;
  income: ReadonlySet<string>;
  damage: ReadonlySet<string>;
  gameValues: ReadonlySet<string>;
  objectives: ReadonlySet<string>;
  // Slots with an actions count in the replay.
  actions: ReadonlySet<number>;
}

export function matchFacts(data: ToolData): MatchFacts {
  const wards = new Set<string>();
  const income = new Set<string>();
  const damage = new Set<string>();
  const objectives = new Set<string>();
  const actions = new Set<number>();
  for (const p of data.match.players) {
    if (p.actions !== null && p.actions !== undefined) actions.add(p.player_slot);
    for (const w of p.obs_log ?? []) wards.add(`${p.player_slot}|observer|${w.time}`);
    for (const w of p.sen_log ?? []) wards.add(`${p.player_slot}|sentry|${w.time}`);
    for (const code of Object.keys(p.gold_reasons ?? {}))
      income.add(`${p.player_slot}|gold|${code}`);
    for (const code of Object.keys(p.xp_reasons ?? {})) income.add(`${p.player_slot}|xp|${code}`);
    for (const unit of Object.keys(p.damage ?? {})) damage.add(`${p.player_slot}|${unit}`);
    if (typeof p.hero_damage === 'number') damage.add(`${p.player_slot}|all`);
  }
  for (const o of data.match.objectives ?? []) {
    const key = typeof o.key === 'string' ? o.key : '';
    if (o.type === 'building_kill' && key.includes('_rax_')) {
      objectives.add(`barracks|${key.includes('goodguys') ? 'radiant' : 'dire'}|${o.time}`);
    }
    if (o.type === 'CHAT_MESSAGE_AEGIS' && typeof o.player_slot === 'number') {
      objectives.add(`aegis|${sideOfSlot(o.player_slot)}|${o.time}`);
    }
    if (o.type === 'CHAT_MESSAGE_MINIBOSS_KILL' && (o.team === 2 || o.team === 3)) {
      objectives.add(`tormentor|${o.team === 2 ? 'radiant' : 'dire'}|${o.time}`);
    }
  }
  const gameValues = new Set<string>();
  if (data.values !== null && data.constantsPatch !== null) {
    for (const key of Object.keys(data.values.heroes))
      gameValues.add(`${data.constantsPatch}|hero|${key}`);
    for (const key of Object.keys(data.values.items))
      gameValues.add(`${data.constantsPatch}|item|${key}`);
    for (const key of Object.keys(data.values.abilities))
      gameValues.add(`${data.constantsPatch}|ability|${key}`);
  }
  return { wards, income, damage, gameValues, objectives, actions };
}

// The identity of a reference, without its chip label: two references are the same fact when
// their keys are equal.
export function evidenceKey(evidence: Evidence): string {
  const entries = Object.entries(evidence)
    .filter(([key]) => key !== 'label')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify(entries);
}
