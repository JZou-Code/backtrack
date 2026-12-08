import type { MatchMetrics, PatchChanges, PlayerMetrics, Side } from '@backtrack/shared';
import { z } from 'zod';
import type { GameConstants } from '../../metrics/index.ts';

// The parts of a stored OpenDota match the tools read. Read loosely: a field in an odd shape is
// read as missing, so one odd field cannot stop a tool. Player names, account ids and the chat
// are never read, so no tool can pass them on.
const count = z.number().nullish().catch(null);
const countRecord = z.record(z.string(), z.number()).nullish().catch(null);
const timeEntry = z.looseObject({ time: z.number() });

const wardEntry = z.looseObject({
  time: z.number(),
  ehandle: z.number().nullish().catch(null),
  key: z.string().nullish().catch(null),
  attackername: z.string().nullish().catch(null),
});

const toolPlayerSchema = z.looseObject({
  player_slot: z.number(),
  hero_id: z.number(),
  gold_t: z.array(z.number()).nullish().catch(null),
  xp_t: z.array(z.number()).nullish().catch(null),
  lh_t: z.array(z.number()).nullish().catch(null),
  dn_t: z.array(z.number()).nullish().catch(null),
  purchase_log: z
    .array(z.looseObject({ time: z.number(), key: z.string() }))
    .nullish()
    .catch(null),
  kills_log: z
    .array(z.looseObject({ time: z.number(), key: z.string() }))
    .nullish()
    .catch(null),
  killed_by: countRecord,
  ability_upgrades_arr: z.array(z.number()).nullish().catch(null),
  ability_uses: countRecord,
  item_uses: countRecord,
  damage: countRecord,
  damage_inflictor: countRecord,
  hero_damage: count,
  tower_damage: count,
  hero_healing: count,
  stuns: count,
  camps_stacked: count,
  obs_log: z.array(wardEntry).nullish().catch(null),
  sen_log: z.array(wardEntry).nullish().catch(null),
  obs_left_log: z.array(wardEntry).nullish().catch(null),
  sen_left_log: z.array(wardEntry).nullish().catch(null),
  gold_reasons: countRecord,
  xp_reasons: countRecord,
  buyback_log: z.array(timeEntry).nullish().catch(null),
  // Orders by unit order type, and OpenDota's actions per minute, which counts the time before the
  // horn as well.
  actions: countRecord,
  actions_per_min: count,
  // Ability uses logged with a hero as the target, by ability and target unit name.
  ability_targets: z.record(z.string(), z.record(z.string(), z.number())).nullish().catch(null),
  // Damage taken from heroes by the ability or item that dealt it; "null" for attacks and other.
  damage_inflictor_received: countRecord,
});
export type ToolPlayer = z.output<typeof toolPlayerSchema>;

const fightPlayerSchema = z.looseObject({
  deaths: count,
  buybacks: count,
  damage: count,
  healing: count,
  gold_delta: count,
  xp_delta: count,
  ability_uses: countRecord,
  item_uses: countRecord,
});

export const toolMatchSchema = z.looseObject({
  match_id: z.number(),
  duration: z.number(),
  radiant_win: z.boolean(),
  players: z.array(toolPlayerSchema),
  teamfights: z
    .array(
      z.looseObject({
        start: z.number(),
        end: z.number(),
        players: z.array(fightPlayerSchema).nullish().catch(null),
      }),
    )
    .nullish()
    .catch(null),
  objectives: z
    .array(
      z.looseObject({
        time: z.number(),
        type: z.string(),
        key: z.unknown().optional(),
        team: z.number().nullish().catch(null),
        player_slot: z.number().nullish().catch(null),
      }),
    )
    .nullish()
    .catch(null),
});
export type ToolMatch = z.output<typeof toolMatchSchema>;

// The constants snapshot's raw files, for game_values. Objects keyed as in dotaconstants.
export interface RawValues {
  heroes: Record<string, unknown>;
  items: Record<string, unknown>;
  abilities: Record<string, unknown>;
}

// Everything a tool may read. Nothing else reaches the model.
export interface ToolData {
  match: ToolMatch;
  metrics: MatchMetrics;
  changes: PatchChanges;
  constants: GameConstants;
  values: RawValues | null;
  // The patch the match was played on, and the patch whose snapshot gave names and values.
  matchPatch: string | null;
  constantsPatch: string | null;
}

export function sideOfSlot(slot: number): Side {
  return slot < 128 ? 'radiant' : 'dire';
}

export function sideName(side: Side): string {
  return side === 'radiant' ? 'Radiant' : 'Dire';
}

export function clock(seconds: number): string {
  const sign = seconds < 0 ? '-' : '';
  const total = Math.abs(Math.round(seconds));
  return `${sign}${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// Text from outside (names, patch notes) as plain data: no control characters, one line, capped.
export function plain(text: string, max = 300): string {
  const clean = text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 3)}...`;
}

function normalise(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export interface ResolvedPlayer {
  slot: number;
  metrics: PlayerMetrics;
  raw: ToolPlayer;
  heroName: string;
  unitName: string | null;
}

export class ToolInputError extends Error {
  override name = 'ToolInputError';
}

export function playerList(data: ToolData): string {
  return data.metrics.players
    .map((p) => `${p.playerSlot} ${p.heroName} (${sideName(p.side)})`)
    .join(', ');
}

// A player by slot, or by hero name: case, spaces and punctuation do not matter, a unique start
// or the unit name (skeleton_king) also match.
export function resolvePlayer(data: ToolData, reference: string | number): ResolvedPlayer {
  const players = data.metrics.players;
  let found: PlayerMetrics | undefined;
  const asText = String(reference).trim();
  if (/^\d{1,3}$/.test(asText)) {
    found = players.find((p) => p.playerSlot === Number(asText));
  } else {
    const wanted = normalise(asText);
    const unit = (p: PlayerMetrics) =>
      normalise(
        (data.constants.heroesById.get(p.heroId)?.unitName ?? '').replace('npc_dota_hero_', ''),
      );
    const exact = players.filter((p) => normalise(p.heroName) === wanted || unit(p) === wanted);
    const starts = players.filter((p) => wanted !== '' && normalise(p.heroName).startsWith(wanted));
    const contains = players.filter(
      (p) => wanted.length >= 3 && normalise(p.heroName).includes(wanted),
    );
    // Initials, such as WK for Wraith King or OD for Outworld Devourer.
    const initials = players.filter(
      (p) =>
        wanted.length >= 2 &&
        p.heroName
          .split(/[\s-]+/)
          .map((word) => word.charAt(0).toLowerCase())
          .join('') === wanted,
    );
    found = [exact, starts, contains, initials].find((list) => list.length === 1)?.[0];
  }
  const raw =
    found === undefined
      ? undefined
      : data.match.players.find((p) => p.player_slot === found?.playerSlot);
  if (found === undefined || raw === undefined) {
    throw new ToolInputError(
      `no player "${plain(asText, 40)}" in this match. Use a slot or a hero name: ${playerList(data)}.`,
    );
  }
  return {
    slot: found.playerSlot,
    metrics: found,
    raw,
    heroName: found.heroName,
    unitName: data.constants.heroesById.get(found.heroId)?.unitName ?? null,
  };
}

// The hero name for a unit name such as npc_dota_hero_nevermore; null for other units.
export function heroOfUnit(data: ToolData, unit: string): string | null {
  return data.constants.heroesByUnitName.get(unit)?.localizedName ?? null;
}

export function slotOfUnit(data: ToolData, unit: string): number | null {
  const hero = data.constants.heroesByUnitName.get(unit);
  if (hero === undefined) return null;
  return data.metrics.players.find((p) => p.heroId === hero.id)?.playerSlot ?? null;
}

// Rows over the cap are cut, and the result says so.
export function capRows<T>(
  rows: readonly T[],
  cap: number,
  what: string,
): { rows: T[]; cut: string | null } {
  return rows.length <= cap
    ? { rows: [...rows], cut: null }
    : { rows: rows.slice(0, cap), cut: `showing ${cap} of ${rows.length} ${what}` };
}
