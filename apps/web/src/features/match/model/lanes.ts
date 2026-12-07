import type { MatchMetrics, PlayerMetrics, Side } from '@dota-postgame/shared';

export interface LanePlayer {
  playerSlot: number;
  heroId: number;
  heroName: string;
  side: Side;
}

// Radiant minus Dire at 10:00.
export interface LaneDiff {
  gold: number;
  xp: number;
  lastHits: number;
}

export interface LaneRow {
  radiant: LanePlayer | null;
  dire: LanePlayer | null;
  diff: LaneDiff | null;
  // Why there is no difference to show.
  reason: string | null;
}

export interface LaneTotalsView {
  radiant: { gold: number; xp: number };
  dire: { gold: number; xp: number };
}

export interface LaneCard {
  laneId: 1 | 2 | 3;
  name: string;
  note: string | null;
  rows: LaneRow[];
  totals: LaneTotalsView | null;
  totalsReason: string | null;
}

export interface OffLanePlayer {
  player: LanePlayer;
  reason: string;
}

const CARDS = [
  { laneId: 3, name: 'Top', note: 'Radiant off lane, Dire safe lane' },
  { laneId: 2, name: 'Middle', note: 'The middle lane for both sides' },
  { laneId: 1, name: 'Bottom', note: 'Radiant safe lane, Dire off lane' },
] as const;

function lanePlayer(player: PlayerMetrics): LanePlayer {
  return {
    playerSlot: player.playerSlot,
    heroId: player.heroId,
    heroName: player.heroName,
    side: player.side,
  };
}

function laneIdOf(player: PlayerMetrics): number | null {
  if (!player.laning.applies || player.laning.value.roaming) return null;
  return player.laning.value.laneId;
}

function offLaneReason(player: PlayerMetrics): string {
  if (!player.laning.applies) return player.laning.reason;
  const { laneId, roaming } = player.laning.value;
  if (roaming) return 'roaming';
  if (laneId === 4 || laneId === 5) return 'in the jungle';
  return 'lane unknown';
}

// Net worth rank in the lane, as the metrics give it, or by net worth when they give none.
function byRank(players: PlayerMetrics[]): PlayerMetrics[] {
  const rank = (p: PlayerMetrics) =>
    p.laning.applies && p.laning.value.comparison.applies
      ? p.laning.value.comparison.value.rank
      : null;
  return [...players].sort(
    (a, b) =>
      (rank(a) ?? Infinity) - (rank(b) ?? Infinity) ||
      b.basic.netWorth - a.basic.netWorth ||
      a.playerSlot - b.playerSlot,
  );
}

function noPairReason(player: PlayerMetrics): string {
  if (!player.laning.applies) return player.laning.reason;
  const { comparison } = player.laning.value;
  if (!comparison.applies) return comparison.reason;
  return comparison.value.pair.applies ? 'no enemy at this rank' : comparison.value.pair.reason;
}

function row(radiant: PlayerMetrics | undefined, dire: PlayerMetrics | undefined): LaneRow {
  const base = {
    radiant: radiant === undefined ? null : lanePlayer(radiant),
    dire: dire === undefined ? null : lanePlayer(dire),
  };
  if (radiant === undefined || dire === undefined) {
    const alone = radiant ?? dire;
    return { ...base, diff: null, reason: alone === undefined ? null : noPairReason(alone) };
  }
  if (!radiant.laning.applies || !radiant.laning.value.comparison.applies) {
    return { ...base, diff: null, reason: noPairReason(radiant) };
  }
  const { pair } = radiant.laning.value.comparison.value;
  if (!pair.applies || pair.value.opponent.playerSlot !== dire.playerSlot) {
    return { ...base, diff: null, reason: noPairReason(radiant) };
  }
  const at10 = pair.value.differences.find((mark) => mark.minute === 10);
  if (at10 === undefined) return { ...base, diff: null, reason: 'no difference at 10:00' };
  if (!at10.value.applies) return { ...base, diff: null, reason: at10.value.reason };
  const { gold, xp, lastHits } = at10.value.value;
  return { ...base, diff: { gold, xp, lastHits }, reason: null };
}

function totals(players: PlayerMetrics[]): Pick<LaneCard, 'totals' | 'totalsReason'> {
  let reason: string | null = null;
  for (const player of players) {
    if (!player.laning.applies) continue;
    const { comparison } = player.laning.value;
    if (!comparison.applies) {
      reason ??= comparison.reason;
      continue;
    }
    const { totalsAt10 } = comparison.value;
    if (!totalsAt10.applies) {
      reason ??= totalsAt10.reason;
      continue;
    }
    const t = totalsAt10.value;
    const own = { gold: t.ownGold, xp: t.ownXp };
    const enemy = { gold: t.enemyGold, xp: t.enemyXp };
    return {
      totals:
        player.side === 'radiant' ? { radiant: own, dire: enemy } : { radiant: enemy, dire: own },
      totalsReason: null,
    };
  }
  return { totals: null, totalsReason: reason ?? 'no player in this lane' };
}

// The three lanes with their players paired by net worth rank, and everyone not in a lane.
export function laneReport(metrics: MatchMetrics): { cards: LaneCard[]; offLane: OffLanePlayer[] } {
  const offLane = metrics.players
    .filter((player) => laneIdOf(player) === null || ![1, 2, 3].includes(laneIdOf(player) ?? 0))
    .map((player) => ({ player: lanePlayer(player), reason: offLaneReason(player) }));

  const cards = CARDS.map(({ laneId, name, note }): LaneCard => {
    const inLane = metrics.players.filter((player) => laneIdOf(player) === laneId);
    const radiant = byRank(inLane.filter((p) => p.side === 'radiant'));
    const dire = byRank(inLane.filter((p) => p.side === 'dire'));
    const rows = Array.from({ length: Math.max(radiant.length, dire.length) }, (_, index) =>
      row(radiant[index], dire[index]),
    );
    return { laneId, name, note, rows, ...totals([...radiant, ...dire]) };
  });

  return { cards, offLane };
}
