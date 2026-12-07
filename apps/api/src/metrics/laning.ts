import { isRadiantPlayer, type OpenDotaMatch, type OpenDotaPlayer } from '../opendota/index.ts';
import { heroName, type GameConstants } from './game-constants.ts';
import { missingSeries, seriesAt } from './series.ts';
import {
  applies,
  notApplicable,
  type Block,
  type LaneComparison,
  type LaneMark,
  type LanePair,
  type LaneTotals,
  type LaningMetrics,
  type MinuteMark,
  type PlayerRef,
} from './types.ts';

export const LANE_MINUTES = [5, 10] as const;

// OpenDota's lane values.
const LANE_NAMES: Readonly<Record<number, string>> = {
  1: 'bottom',
  2: 'middle',
  3: 'top',
  4: 'Radiant jungle',
  5: 'Dire jungle',
};

const LANES = new Set([1, 2, 3]);

function laneSeries(player: OpenDotaPlayer) {
  return { lh_t: player.lh_t, dn_t: player.dn_t, gold_t: player.gold_t, xp_t: player.xp_t };
}

export function laneMark(player: OpenDotaPlayer, minute: number): Block<LaneMark> {
  const values = seriesAt(laneSeries(player), minute);
  if (!values.applies) return values;
  return applies({
    lastHits: values.value.lh_t,
    denies: values.value.dn_t,
    gold: values.value.gold_t,
    xp: values.value.xp_t,
  });
}

function subtract(a: Block<LaneMark>, b: Block<LaneMark>): Block<LaneMark> {
  if (!a.applies) return a;
  if (!b.applies) return notApplicable(`opponent: ${b.reason}`);
  return applies({
    lastHits: a.value.lastHits - b.value.lastHits,
    denies: a.value.denies - b.value.denies,
    gold: a.value.gold - b.value.gold,
    xp: a.value.xp - b.value.xp,
  });
}

function sumAt(
  players: readonly OpenDotaPlayer[],
  minute: number,
): Block<{ gold: number; xp: number }> {
  let gold = 0;
  let xp = 0;
  for (const player of players) {
    const values = seriesAt({ gold_t: player.gold_t, xp_t: player.xp_t }, minute);
    if (!values.applies) return notApplicable(`slot ${player.player_slot}: ${values.reason}`);
    gold += values.value.gold_t;
    xp += values.value.xp_t;
  }
  return applies({ gold, xp });
}

function laneTotalsAt10(
  own: readonly OpenDotaPlayer[],
  enemies: readonly OpenDotaPlayer[],
): Block<LaneTotals> {
  const ownSum = sumAt(own, 10);
  if (!ownSum.applies) return ownSum;
  const enemySum = sumAt(enemies, 10);
  if (!enemySum.applies) return enemySum;
  return applies({
    ownPlayers: own.map((p) => p.player_slot),
    enemyPlayers: enemies.map((p) => p.player_slot),
    ownGold: ownSum.value.gold,
    enemyGold: enemySum.value.gold,
    goldDifference: ownSum.value.gold - enemySum.value.gold,
    ownXp: ownSum.value.xp,
    enemyXp: enemySum.value.xp,
    xpDifference: ownSum.value.xp - enemySum.value.xp,
  });
}

function compare(
  player: OpenDotaPlayer,
  match: OpenDotaMatch,
  constants: GameConstants,
): Block<LaneComparison> {
  const lane = player.lane ?? null;
  if (lane === null) return notApplicable('no lane in the data');
  if (player.is_roaming === true) return notApplicable('the player was roaming');
  if (!LANES.has(lane)) return notApplicable('the player was in the jungle');

  const radiant = isRadiantPlayer(player);
  const inLane = (other: OpenDotaPlayer) => other.lane === lane && other.is_roaming !== true;
  const own = match.players.filter((other) => isRadiantPlayer(other) === radiant && inLane(other));
  const enemies = match.players.filter(
    (other) => isRadiantPlayer(other) !== radiant && inLane(other),
  );
  if (enemies.length === 0) return notApplicable('no enemy in the same lane');
  if (Math.abs(own.length - enemies.length) >= 2) {
    return notApplicable(`uneven lane: ${own.length} against ${enemies.length}`);
  }

  const rank = byNetWorth(own).indexOf(player) + 1;
  return applies({
    rank,
    ownPlayers: own.length,
    enemyPlayers: enemies.length,
    pair: pairAtRank(player, byNetWorth(enemies)[rank - 1], rank, constants),
    totalsAt10: laneTotalsAt10(own, enemies),
  });
}

// Highest final net worth first. Ties go to the lower slot.
function byNetWorth(players: readonly OpenDotaPlayer[]): OpenDotaPlayer[] {
  return [...players].sort((a, b) => b.net_worth - a.net_worth || a.player_slot - b.player_slot);
}

function pairAtRank(
  player: OpenDotaPlayer,
  opponent: OpenDotaPlayer | undefined,
  rank: number,
  constants: GameConstants,
): Block<LanePair> {
  if (opponent === undefined)
    return notApplicable(`no enemy at net worth rank ${rank} in the lane`);
  const opponentMissing = missingSeries(laneSeries(opponent));
  if (opponentMissing !== null) return notApplicable(`opponent's ${opponentMissing}`);
  return applies({
    opponent: {
      playerSlot: opponent.player_slot,
      heroName: heroName(constants, opponent.hero_id),
      netWorth: opponent.net_worth,
    },
    differences: LANE_MINUTES.map((minute) => ({
      minute,
      value: subtract(laneMark(player, minute), laneMark(opponent, minute)),
    })),
  });
}

export function laningMetrics(
  player: OpenDotaPlayer,
  match: OpenDotaMatch,
  constants: GameConstants,
): Block<LaningMetrics> {
  const missing = missingSeries(laneSeries(player));
  if (missing !== null) return notApplicable(missing);

  const laneId = player.lane ?? null;
  const roaming = player.is_roaming === true;
  const radiant = isRadiantPlayer(player);
  const opponents: PlayerRef[] =
    laneId !== null && LANES.has(laneId) && !roaming
      ? match.players
          .filter(
            (other) =>
              isRadiantPlayer(other) !== radiant &&
              other.lane === laneId &&
              other.is_roaming !== true,
          )
          .map((other) => ({
            playerSlot: other.player_slot,
            heroName: heroName(constants, other.hero_id),
          }))
      : [];
  const marks: MinuteMark<LaneMark>[] = LANE_MINUTES.map((minute) => ({
    minute,
    value: laneMark(player, minute),
  }));

  return applies({
    laneId,
    lane: laneId === null ? 'unknown' : (LANE_NAMES[laneId] ?? `lane ${laneId}`),
    laneRole: player.lane_role ?? null,
    roaming,
    marks,
    opponents,
    comparison: compare(player, match, constants),
  });
}
