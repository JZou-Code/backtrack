import { isParsed, isRadiantPlayer, type OpenDotaMatch } from '../opendota/index.ts';

export interface TimedEvent {
  time: number;
  key: string;
  [field: string]: unknown;
}

// One row of the matches table.
export interface MatchRow {
  matchId: number;
  startTime: Date;
  durationSeconds: number;
  radiantWin: boolean;
  gameMode: number;
  lobbyType: number;
  opendotaPatchId: number | null;
  patchNumber: string | null;
  isParsed: boolean;
  rawBlobKey: string;
  fetchedAt: Date;
}

// One row of the match_players table. The time series and logs are null until the match is parsed.
export interface MatchPlayerRow {
  matchId: number;
  playerSlot: number;
  accountId: number | null;
  heroId: number;
  isRadiant: boolean;
  kills: number;
  deaths: number;
  assists: number;
  lastHits: number;
  denies: number;
  goldPerMin: number;
  xpPerMin: number;
  netWorth: number;
  level: number;
  laneRole: number | null;
  rankTier: number | null;
  goldT: number[] | null;
  xpT: number[] | null;
  lhT: number[] | null;
  dnT: number[] | null;
  purchaseLog: TimedEvent[] | null;
  killsLog: TimedEvent[] | null;
  deathsLog: TimedEvent[] | null;
}

export interface MatchRows {
  match: MatchRow;
  players: MatchPlayerRow[];
}

export interface MatchRowsContext {
  rawBlobKey: string;
  fetchedAt: Date;
  patchNumber: string | null;
}

export function matchBlobKey(matchId: number): string {
  return `opendota/matches/${matchId}.json`;
}

export function toMatchRows(match: OpenDotaMatch, context: MatchRowsContext): MatchRows {
  return {
    match: {
      matchId: match.match_id,
      startTime: new Date(match.start_time * 1000),
      durationSeconds: match.duration,
      radiantWin: match.radiant_win,
      gameMode: match.game_mode,
      lobbyType: match.lobby_type,
      opendotaPatchId: match.patch ?? null,
      patchNumber: context.patchNumber,
      isParsed: isParsed(match),
      rawBlobKey: context.rawBlobKey,
      fetchedAt: context.fetchedAt,
    },
    players: match.players.map((player) => ({
      matchId: match.match_id,
      playerSlot: player.player_slot,
      accountId: player.account_id ?? null,
      heroId: player.hero_id,
      isRadiant: isRadiantPlayer(player),
      kills: player.kills,
      deaths: player.deaths,
      assists: player.assists,
      lastHits: player.last_hits,
      denies: player.denies,
      goldPerMin: player.gold_per_min,
      xpPerMin: player.xp_per_min,
      netWorth: player.net_worth,
      level: player.level,
      laneRole: player.lane_role ?? null,
      rankTier: player.rank_tier ?? null,
      goldT: player.gold_t ?? null,
      xpT: player.xp_t ?? null,
      lhT: player.lh_t ?? null,
      dnT: player.dn_t ?? null,
      purchaseLog: player.purchase_log ?? null,
      killsLog: player.kills_log ?? null,
      deathsLog: player.deaths_log ?? null,
    })),
  };
}
