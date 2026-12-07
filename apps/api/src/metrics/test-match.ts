import { matchSchema, type OpenDotaMatch } from '../opendota/index.ts';
import { parseGameConstants, type GameConstants } from './game-constants.ts';

type Raw = Record<string, unknown>;

export const SLOTS = [0, 1, 2, 3, 4, 128, 129, 130, 131, 132] as const;

const HERO_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// Builds a typed match for tests. Players get zeros unless the overrides say otherwise.
export function buildMatch(players: readonly Raw[], overrides: Raw = {}): OpenDotaMatch {
  return matchSchema.parse({
    match_id: 1,
    start_time: 1795600000,
    duration: 1800,
    radiant_win: true,
    game_mode: 22,
    lobby_type: 7,
    version: 22,
    ...overrides,
    players: players.map((player, index) => ({
      player_slot: SLOTS[index] ?? index,
      hero_id: HERO_IDS[index] ?? index + 1,
      kills: 0,
      deaths: 0,
      assists: 0,
      last_hits: 0,
      denies: 0,
      gold_per_min: 0,
      xp_per_min: 0,
      net_worth: 0,
      level: 1,
      ...player,
    })),
  });
}

// A series of `length` values where the value at minute m is m times step.
export function linear(step: number, length = 31): number[] {
  // Adding 0 turns -0 into 0, as JSON does.
  return Array.from({ length }, (_, minute) => minute * step + 0);
}

export const TEST_CONSTANTS: GameConstants = parseGameConstants(
  '7.42a',
  {
    '1': { id: 1, name: 'npc_dota_hero_antimage', localized_name: 'Anti-Mage' },
    '2': { id: 2, name: 'npc_dota_hero_axe', localized_name: 'Axe' },
    '3': { id: 3, name: 'npc_dota_hero_bane', localized_name: 'Bane' },
    '4': { id: 4, name: 'npc_dota_hero_bloodseeker', localized_name: 'Bloodseeker' },
    '5': { id: 5, name: 'npc_dota_hero_crystal_maiden', localized_name: 'Crystal Maiden' },
    '6': { id: 6, name: 'npc_dota_hero_drow_ranger', localized_name: 'Drow Ranger' },
    '7': { id: 7, name: 'npc_dota_hero_earthshaker', localized_name: 'Earthshaker' },
    '8': { id: 8, name: 'npc_dota_hero_juggernaut', localized_name: 'Juggernaut' },
    '9': { id: 9, name: 'npc_dota_hero_mirana', localized_name: 'Mirana' },
    '10': { id: 10, name: 'npc_dota_hero_morphling', localized_name: 'Morphling' },
  },
  {
    blink: {
      id: 1,
      dname: 'Blink Dagger',
      cost: 2250,
      qual: 'component',
      components: null,
      abilities: [{ type: 'active', title: 'Blink' }],
    },
    reaver: { id: 2, dname: 'Reaver', cost: 2800, qual: 'secret_shop', components: null },
    overwhelming_blink: {
      id: 3,
      dname: 'Overwhelming Blink',
      cost: 6800,
      qual: 'epic',
      components: ['blink', 'reaver'],
    },
    yasha: {
      id: 4,
      dname: 'Yasha',
      cost: 2050,
      qual: 'artifact',
      components: ['blade_of_alacrity'],
    },
    sange: { id: 5, dname: 'Sange', cost: 2050, qual: 'artifact', components: ['ogre_axe'] },
    sange_and_yasha: {
      id: 6,
      dname: 'Sange and Yasha',
      cost: 4100,
      qual: 'artifact',
      components: ['sange', 'yasha'],
    },
    blade_of_alacrity: { id: 7, dname: 'Blade of Alacrity', cost: 1000, qual: 'component' },
    ogre_axe: { id: 8, dname: 'Ogre Axe', cost: 1000, qual: 'component' },
    black_king_bar: {
      id: 9,
      dname: 'Black King Bar',
      cost: 4050,
      qual: 'epic',
      components: ['ogre_axe', 'mithril_hammer'],
    },
    recipe_black_king_bar: { id: 10, dname: 'Black King Bar Recipe', cost: 2050 },
    moon_shard: { id: 11, dname: 'Moon Shard', cost: 4000, qual: 'consumable' },
    ward_dispenser: { id: 12, dname: 'Observer and Sentry Wards', cost: 2000 },
    tango: { id: 13, dname: 'Tango', cost: 90, qual: 'consumable' },
    ultimate_scepter: { id: 14, dname: "Aghanim's Scepter", cost: 4200, qual: 'rare' },
    glimmer_cape: { id: 15, dname: 'Glimmer Cape', cost: 1950, qual: 'rare' },
    psychic_headband: { id: 16, dname: 'Psychic Headband' },
  },
);
