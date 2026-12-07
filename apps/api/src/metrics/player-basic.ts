import type { OpenDotaPlayer } from '../opendota/index.ts';
import type { GameConstants } from './game-constants.ts';
import {
  applies,
  notApplicable,
  type BasicMetrics,
  type Benchmark,
  type Block,
  type GoldXp,
  type ItemRef,
  type MinuteMark,
  type PlayerSeries,
} from './types.ts';
import { missingSeries, seriesAt } from './series.ts';

// OpenDota's account id for a player who hides their profile, when it is not null.
const ANONYMOUS_ACCOUNT_ID = 4294967295;

export function itemRef(constants: GameConstants, id: number): ItemRef {
  const item = constants.itemsById.get(id);
  return { id, key: item?.key ?? null, name: item?.name ?? `item ${id}` };
}

function items(constants: GameConstants, ids: readonly (number | null | undefined)[]): ItemRef[] {
  return ids.flatMap((id) =>
    id === null || id === undefined || id === 0 ? [] : [itemRef(constants, id)],
  );
}

export function basicMetrics(player: OpenDotaPlayer, constants: GameConstants): BasicMetrics {
  const neutral = player.item_neutral;
  return {
    kills: player.kills,
    deaths: player.deaths,
    assists: player.assists,
    lastHits: player.last_hits,
    denies: player.denies,
    goldPerMin: player.gold_per_min,
    xpPerMin: player.xp_per_min,
    netWorth: player.net_worth,
    level: player.level,
    items: items(constants, [
      player.item_0,
      player.item_1,
      player.item_2,
      player.item_3,
      player.item_4,
      player.item_5,
    ]),
    backpack: items(constants, [player.backpack_0, player.backpack_1, player.backpack_2]),
    neutralItem:
      neutral === null || neutral === undefined || neutral === 0
        ? null
        : itemRef(constants, neutral),
    rankTier: player.rank_tier ?? null,
    accountPublic:
      player.account_id !== null &&
      player.account_id !== undefined &&
      player.account_id !== ANONYMOUS_ACCOUNT_ID,
  };
}

export const GOLD_XP_MINUTES = [10, 20, 30] as const;

export function goldXpMetrics(player: OpenDotaPlayer): Block<MinuteMark<GoldXp>[]> {
  const series = { gold_t: player.gold_t, xp_t: player.xp_t };
  const missing = missingSeries(series);
  if (missing !== null) return notApplicable(missing);
  return applies(
    GOLD_XP_MINUTES.map((minute) => {
      const values = seriesAt(series, minute);
      return {
        minute,
        value: values.applies
          ? applies({ gold: values.value.gold_t, xp: values.value.xp_t })
          : values,
      };
    }),
  );
}

export function playerSeries(player: OpenDotaPlayer): Block<PlayerSeries> {
  const { gold_t: gold, xp_t: xp } = player;
  if (gold === null || gold === undefined || xp === null || xp === undefined) {
    return notApplicable(missingSeries({ gold_t: gold, xp_t: xp }) ?? 'series missing');
  }
  return applies({ gold: [...gold], xp: [...xp] });
}

export function benchmarkMetrics(player: OpenDotaPlayer): Block<Record<string, Benchmark>> {
  const benchmarks = player.benchmarks;
  if (benchmarks === null || benchmarks === undefined) {
    return notApplicable('no benchmarks in the data');
  }
  return applies(
    Object.fromEntries(
      Object.entries(benchmarks).map(([name, value]) => [
        name,
        { raw: value.raw ?? null, pct: value.pct ?? null },
      ]),
    ),
  );
}
