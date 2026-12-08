import { z } from 'zod';

const int = () => z.number().int();

const timedEvent = z.looseObject({ time: z.number(), key: z.string() });

const wardEvent = z.looseObject({
  time: z.number(),
  x: z.number().nullish(),
  y: z.number().nullish(),
  ehandle: z.number().nullish(),
});

// Blocks that only metrics read. A block in an unexpected shape becomes null rather than failing
// the whole match.
function optionalBlock<T extends z.ZodType>(schema: T) {
  return schema.nullish().catch(null);
}

const benchmarkSchema = z.looseObject({
  raw: z.number().nullish(),
  pct: z.number().nullish(),
});

const teamfightSchema = z.looseObject({
  // Game time in seconds.
  start: z.number(),
  end: z.number(),
  last_death: z.number().nullish(),
  deaths: z.number().nullish(),
  // In the same order as the match's players.
  players: z.array(
    z.looseObject({
      deaths: z.number().nullish(),
      gold_delta: z.number().nullish(),
      xp_delta: z.number().nullish(),
    }),
  ),
});

const objectiveSchema = z.looseObject({
  time: z.number(),
  type: z.string(),
  key: z.union([z.string(), z.number()]).nullish(),
  team: z.number().nullish(),
  player_slot: z.number().nullish(),
  // Set on first blood: the slot of the player who died.
  victim_player_slot: z.number().nullish(),
  unit: z.string().nullish(),
});

const playerSchema = z.looseObject({
  player_slot: int(),
  // null or missing for a player who hides their account.
  account_id: int().nullish(),
  hero_id: int(),
  isRadiant: z.boolean().optional(),
  kills: int(),
  deaths: int(),
  assists: int(),
  last_hits: int(),
  denies: int(),
  gold_per_min: int(),
  xp_per_min: int(),
  net_worth: int(),
  level: int(),
  // 1 bottom, 2 middle, 3 top, 4 Radiant jungle, 5 Dire jungle.
  lane: int().nullish(),
  // 1 safe lane, 2 middle, 3 off lane, 4 jungle.
  lane_role: int().nullish(),
  is_roaming: z.boolean().nullish(),
  rank_tier: int().nullish(),
  // Item ids. 0 is an empty slot.
  item_0: int().nullish(),
  item_1: int().nullish(),
  item_2: int().nullish(),
  item_3: int().nullish(),
  item_4: int().nullish(),
  item_5: int().nullish(),
  backpack_0: int().nullish(),
  backpack_1: int().nullish(),
  backpack_2: int().nullish(),
  item_neutral: int().nullish(),
  benchmarks: optionalBlock(z.record(z.string(), benchmarkSchema)),
  // Totals over the match. Damage and healing are in the basic data of recent matches; wards,
  // stacks and stun time only in a parsed one. An odd value is read as missing.
  hero_damage: z.number().nullish().catch(null),
  tower_damage: z.number().nullish().catch(null),
  hero_healing: z.number().nullish().catch(null),
  obs_placed: z.number().nullish().catch(null),
  sen_placed: z.number().nullish().catch(null),
  camps_stacked: z.number().nullish().catch(null),
  stuns: z.number().nullish().catch(null),
  // Game time in seconds of each entry in the per-minute series.
  times: z.array(z.number()).nullish(),
  gold_t: z.array(z.number()).nullish(),
  xp_t: z.array(z.number()).nullish(),
  lh_t: z.array(z.number()).nullish(),
  dn_t: z.array(z.number()).nullish(),
  purchase_log: z.array(timedEvent).nullish(),
  kills_log: z.array(timedEvent).nullish(),
  deaths_log: z.array(timedEvent).nullish(),
  // Parsed only. Times are game seconds from the horn.
  buyback_log: optionalBlock(z.array(z.looseObject({ time: z.number() }))),
  // key: the rune type, a string in current parses and a number in older ones.
  runes_log: optionalBlock(
    z.array(z.looseObject({ time: z.number(), key: z.union([z.string(), z.number()]) })),
  ),
  // event: 'disconnect' or 'reconnect'.
  connection_log: optionalBlock(z.array(z.looseObject({ time: z.number(), event: z.string() }))),
  // Damage taken by source unit name.
  damage_taken: optionalBlock(z.record(z.string(), z.number())),
  // Wards placed and gone, in map cells; ehandle pairs a ward with its end.
  obs_log: optionalBlock(z.array(wardEvent)),
  sen_log: optionalBlock(z.array(wardEvent)),
  obs_left_log: optionalBlock(z.array(wardEvent)),
  sen_left_log: optionalBlock(z.array(wardEvent)),
  // Samples a second up to 10:00 by map cell: { x: { y: count } }.
  lane_pos: optionalBlock(z.record(z.string(), z.record(z.string(), z.number()))),
});

export const matchSchema = z.looseObject({
  match_id: int().positive(),
  // Unix seconds.
  start_time: int(),
  duration: int(),
  radiant_win: z.boolean(),
  game_mode: int(),
  lobby_type: int(),
  // OpenDota's own patch counter, not a patch number such as 7.42.
  patch: int().nullish(),
  // null until OpenDota has parsed the replay.
  version: int().nullish(),
  // Clipped to 0 when first blood came before the horn. The objectives keep the real time.
  first_blood_time: z.number().nullish(),
  // The kill score each side ended with. 0 to 0 in some old matches that have player kills.
  radiant_score: int().nullish(),
  dire_score: int().nullish(),
  // One value per minute. Positive means Radiant is ahead.
  radiant_gold_adv: optionalBlock(z.array(z.number())),
  radiant_xp_adv: optionalBlock(z.array(z.number())),
  // The draft from Valve's match details, also in an unparsed match. team 0 is Radiant.
  picks_bans: optionalBlock(
    z.array(z.looseObject({ order: int(), team: int(), is_pick: z.boolean(), hero_id: int() })),
  ),
  // Parsed from patch 7.32e on: when each pause began, in game seconds, and how long it lasted.
  pauses: optionalBlock(z.array(z.looseObject({ time: z.number(), duration: z.number() }))),
  teamfights: optionalBlock(z.array(teamfightSchema)),
  objectives: optionalBlock(z.array(objectiveSchema)),
  players: z.array(playerSchema),
});

export type OpenDotaMatch = z.output<typeof matchSchema>;
export type OpenDotaPlayer = z.output<typeof playerSchema>;
export type OpenDotaTeamfight = z.output<typeof teamfightSchema>;
export type OpenDotaObjective = z.output<typeof objectiveSchema>;
export type OpenDotaBenchmark = z.output<typeof benchmarkSchema>;

export function isParsed(match: OpenDotaMatch): boolean {
  return match.version !== null && match.version !== undefined;
}

export function isRadiantPlayer(player: OpenDotaPlayer): boolean {
  // Slots 0 to 127 are Radiant and 128 and up are Dire.
  return player.isRadiant ?? player.player_slot < 128;
}
