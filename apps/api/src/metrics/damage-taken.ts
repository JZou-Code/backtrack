import { isRadiantPlayer, type OpenDotaMatch, type OpenDotaPlayer } from '../opendota/index.ts';
import { heroName, type GameConstants } from './game-constants.ts';
import { applies, notApplicable, type Block, type DamageTaken } from './types.ts';

// damage_taken counts every combat log damage entry whose target is this hero (not an illusion),
// keyed by the damage source's unit name (odota/parser, read 2026-12-08). On the stored matches
// each hero's entry for an enemy equals that enemy's damage to it, and a hero's combat log damage
// to enemy heroes equals Valve's own hero_damage counter, so the amounts are after reductions and
// an illusion's damage is credited to its owner.
const BUILDING =
  /^(dota_fountain|npc_dota_(goodguys|badguys)_(tower|fort|melee_rax|range_rax|barracks|fillers|healers))/;
const LANE_CREEP = /^npc_dota_(creep_(goodguys|badguys)_|(goodguys|badguys)_siege)/;
const NEUTRAL = /^npc_dota_neutral_/;
const BOSS = /^npc_dota_(roshan|cosmic_roshan|miniboss)/;

export function damageTakenMetrics(
  player: OpenDotaPlayer,
  match: OpenDotaMatch,
  constants: GameConstants,
): Block<DamageTaken> {
  const taken = player.damage_taken;
  if (taken === null || taken === undefined)
    return notApplicable('the parse holds no damage taken');
  const unitOf = new Map<string, OpenDotaPlayer>();
  for (const other of match.players) {
    const unit = constants.heroesById.get(other.hero_id)?.unitName;
    if (unit === undefined) return notApplicable(`no unit name for hero ${other.hero_id}`);
    unitOf.set(unit, other);
  }
  const radiant = isRadiantPlayer(player);
  const result: DamageTaken = {
    total: 0,
    enemyHeroes: 0,
    alliedHeroes: 0,
    self: 0,
    buildings: 0,
    laneCreeps: 0,
    neutrals: 0,
    bosses: 0,
    other: 0,
    byEnemyHero: [],
  };
  for (const [source, amount] of Object.entries(taken)) {
    result.total += amount;
    const hero = unitOf.get(source);
    if (hero !== undefined) {
      if (hero.player_slot === player.player_slot) result.self += amount;
      else if (isRadiantPlayer(hero) === radiant) result.alliedHeroes += amount;
      else {
        result.enemyHeroes += amount;
        result.byEnemyHero.push({
          playerSlot: hero.player_slot,
          heroName: heroName(constants, hero.hero_id),
          amount,
        });
      }
    } else if (BUILDING.test(source)) result.buildings += amount;
    else if (LANE_CREEP.test(source)) result.laneCreeps += amount;
    else if (NEUTRAL.test(source)) result.neutrals += amount;
    else if (BOSS.test(source)) result.bosses += amount;
    else result.other += amount;
  }
  result.byEnemyHero.sort((a, b) => b.amount - a.amount || a.playerSlot - b.playerSlot);
  return applies(result);
}
