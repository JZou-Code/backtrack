import { isParsed, isRadiantPlayer, type OpenDotaMatch } from '../opendota/index.ts';
import { deathMetrics } from './deaths.ts';
import { heroName, type GameConstants } from './game-constants.ts';
import { gameModeName, isStandardGameMode } from './game-modes.ts';
import { itemTimings } from './item-timings.ts';
import { laningMetrics } from './laning.ts';
import { basicMetrics, benchmarkMetrics, goldXpMetrics, playerSeries } from './player-basic.ts';
import { positionMetrics } from './positions.ts';
import { radarMetrics } from './radar.ts';
import { leadMetrics, objectiveMetrics, teamfightMetrics } from './team.ts';
import {
  applies,
  METRICS_VERSION,
  notApplicable,
  type Block,
  type MatchMetrics,
  type PlayerMetrics,
} from './types.ts';

// Both teams' total at each minute: the sum of every player's series. null when a player has none.
export function teamTotals(match: OpenDotaMatch, series: 'gold_t' | 'xp_t'): number[] | null {
  const all = match.players.map((player) => player[series]);
  if (all.some((values) => values === null || values === undefined)) return null;
  const length = Math.min(...all.map((values) => values?.length ?? 0));
  return Array.from({ length }, (_, minute) =>
    all.reduce((sum, values) => sum + (values?.[minute] ?? 0), 0),
  );
}

export function matchScope(match: OpenDotaMatch): Block<'full'> {
  if (!isParsed(match)) return notApplicable('match not parsed');
  if (match.players.length !== 10) {
    return notApplicable(`not a standard 5v5: ${match.players.length} players`);
  }
  if (!isStandardGameMode(match.game_mode)) {
    return notApplicable(
      `not a standard 5v5: game mode ${match.game_mode} (${gameModeName(match.game_mode)})`,
    );
  }
  return applies('full');
}

// Pure: the same match and constants always give the same metrics.
export function computeMatchMetrics(match: OpenDotaMatch, constants: GameConstants): MatchMetrics {
  const scope = matchScope(match);
  const skip = scope.applies ? null : notApplicable(scope.reason);

  const players = match.players.map((player): PlayerMetrics => ({
    playerSlot: player.player_slot,
    side: isRadiantPlayer(player) ? 'radiant' : 'dire',
    heroId: player.hero_id,
    heroName: heroName(constants, player.hero_id),
    basic: basicMetrics(player, constants),
    laning: skip ?? laningMetrics(player, match, constants),
    benchmarks: skip ?? benchmarkMetrics(player),
    itemTimings: skip ?? itemTimings(player.purchase_log, constants),
    deaths: skip ?? deathMetrics(player, match, constants),
    goldXp: skip ?? goldXpMetrics(player),
    series: skip ?? playerSeries(player),
  }));

  const positions = skip ?? positionMetrics(players);
  // The radar needs ten players in a standard mode, not a parse: an unparsed match shows the axes
  // its basic data has.
  const radarScope =
    match.players.length === 10 && isStandardGameMode(match.game_mode) ? null : skip;

  return {
    metricsVersion: METRICS_VERSION,
    matchId: match.match_id,
    constantsPatch: constants.patchNumber,
    durationSeconds: match.duration,
    gameMode: { id: match.game_mode, name: gameModeName(match.game_mode) },
    lobbyType: match.lobby_type,
    radiantWin: match.radiant_win,
    parsed: isParsed(match),
    playerCount: match.players.length,
    scope,
    players,
    netWorthLead:
      skip ??
      leadMetrics(
        match.radiant_gold_adv,
        'radiant_gold_adv',
        match.radiant_win,
        teamTotals(match, 'gold_t'),
      ),
    xpLead:
      skip ??
      leadMetrics(
        match.radiant_xp_adv,
        'radiant_xp_adv',
        match.radiant_win,
        teamTotals(match, 'xp_t'),
      ),
    teamfights: skip ?? teamfightMetrics(match),
    objectives: skip ?? objectiveMetrics(match, constants),
    positions,
    radar: radarScope ?? radarMetrics(match, players, positions),
  };
}
