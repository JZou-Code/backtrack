import type { HeroImages, JobView, MatchView } from '@backtrack/shared';
import type { RetryPolicy } from '../config/index.ts';
import {
  isParseNotRequested,
  MATCH_NOT_FOUND,
  retryDecision,
  type MatchJob,
  type MatchRow,
} from '../matches/index.ts';
import {
  basicMetrics,
  cdnUrl,
  gameModeName,
  heroName,
  type GameConstants,
} from '../metrics/index.ts';
import { isRadiantPlayer, type OpenDotaMatch } from '../opendota/index.ts';

export function toJobView(job: MatchJob, now: Date, policy: RetryPolicy): JobView {
  const retry = retryDecision(job, now, policy);
  return {
    matchId: job.matchId,
    status: job.status,
    attempts: job.attempts,
    lastError: job.lastError,
    matchNotFound: job.status === 'failed' && job.lastError === MATCH_NOT_FOUND,
    parseNotRequested: job.status === 'done_unparsed' && isParseNotRequested(job.lastError),
    retry:
      retry === null
        ? null
        : {
            allowed: retry.allowed,
            retryAt: retry.retryAt?.toISOString() ?? null,
            reason: retry.reason,
          },
    nextCheckAt: job.nextCheckAt?.toISOString() ?? null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

// The stored match with names. Items come from the stored blob; the table does not keep them.
export function toMatchView(
  row: MatchRow,
  match: OpenDotaMatch,
  constants: GameConstants,
): MatchView {
  return {
    matchId: row.matchId,
    startTime: row.startTime.toISOString(),
    durationSeconds: row.durationSeconds,
    radiantWin: row.radiantWin,
    gameMode: { id: row.gameMode, name: gameModeName(row.gameMode) },
    lobbyType: row.lobbyType,
    patchNumber: row.patchNumber,
    isParsed: row.isParsed,
    fetchedAt: row.fetchedAt.toISOString(),
    constantsPatch: constants.patchNumber,
    score: matchScore(match),
    images: matchImages(match, constants),
    players: match.players.map((player) => {
      const basic = basicMetrics(player, constants);
      return {
        playerSlot: player.player_slot,
        side: isRadiantPlayer(player) ? 'radiant' : 'dire',
        heroId: player.hero_id,
        heroName: heroName(constants, player.hero_id),
        kills: basic.kills,
        deaths: basic.deaths,
        assists: basic.assists,
        lastHits: basic.lastHits,
        denies: basic.denies,
        goldPerMin: basic.goldPerMin,
        xpPerMin: basic.xpPerMin,
        netWorth: basic.netWorth,
        level: basic.level,
        items: basic.items,
        backpack: basic.backpack,
        neutralItem: basic.neutralItem,
      };
    }),
  };
}

export function matchScore(match: OpenDotaMatch): MatchView['score'] {
  const kills = { radiant: 0, dire: 0 };
  for (const player of match.players) {
    kills[isRadiantPlayer(player) ? 'radiant' : 'dire'] += player.kills;
  }
  const radiant = match.radiant_score ?? null;
  const dire = match.dire_score ?? null;
  const reported = radiant !== null && dire !== null;
  if (reported && (radiant > 0 || dire > 0 || kills.radiant + kills.dire === 0)) {
    return { radiant, dire, source: 'match' };
  }
  return { ...kills, source: 'player_kills' };
}

// Every hero in the match, and every item a player ended with or bought.
export function matchImages(match: OpenDotaMatch, constants: GameConstants): MatchView['images'] {
  const heroes: Record<string, HeroImages> = {};
  const itemKeys = new Set<string>();
  const addHero = (heroId: number) => {
    const hero = constants.heroesById.get(heroId);
    const portrait = cdnUrl(hero?.img ?? null);
    const icon = cdnUrl(hero?.icon ?? null);
    if (portrait !== null && icon !== null) heroes[String(heroId)] = { portrait, icon };
  };
  // The draft's heroes too: bans and picks not played are not among the players.
  for (const entry of match.picks_bans ?? []) addHero(entry.hero_id);
  for (const player of match.players) {
    addHero(player.hero_id);
    const slots = [
      player.item_0,
      player.item_1,
      player.item_2,
      player.item_3,
      player.item_4,
      player.item_5,
      player.backpack_0,
      player.backpack_1,
      player.backpack_2,
      player.item_neutral,
    ];
    for (const id of slots) {
      const key = id === null || id === undefined ? undefined : constants.itemsById.get(id)?.key;
      if (key !== undefined) itemKeys.add(key);
    }
    for (const purchase of player.purchase_log ?? []) itemKeys.add(purchase.key);
  }
  const items: Record<string, string> = {};
  for (const key of [...itemKeys].sort()) {
    const url = cdnUrl(constants.itemsByKey.get(key)?.img ?? null);
    if (url !== null) items[key] = url;
  }
  return { heroes, items };
}
