import { isParsed, type OpenDotaMatch, type OpenDotaPlayer } from '../opendota/index.ts';
import {
  applies,
  notApplicable,
  type Block,
  type PlayerMetrics,
  type PositionMetrics,
  type RadarAxis,
  type RadarMetrics,
  type RadarPlayer,
  type RadarValue,
  type Side,
  type SupportParts,
} from './types.ts';

export const RADAR_AXES: readonly RadarAxis[] = [
  'farm',
  'damage',
  'push',
  'fight',
  'survival',
  'support',
];

// Fewer axes than this make a shape that says little, so the chart does not apply.
export const RADAR_MIN_AXES = 5;

// Every score is against the best of the ten players in this match, so 100 is the best value of
// the match, not a good value in general.
function relative(raw: number, best: number): number {
  return best > 0 ? Math.round((raw / best) * 100) : 0;
}

function present(values: readonly (number | null | undefined)[]): values is number[] {
  return values.every((value) => typeof value === 'number');
}

interface Row {
  metrics: PlayerMetrics;
  raw: OpenDotaPlayer;
}

function supportParts(raw: OpenDotaPlayer): SupportParts | null {
  const { hero_healing, obs_placed, sen_placed, camps_stacked, stuns } = raw;
  if (!present([hero_healing, obs_placed, sen_placed, camps_stacked, stuns])) return null;
  return {
    healing: hero_healing ?? 0,
    wardsPlaced: (obs_placed ?? 0) + (sen_placed ?? 0),
    campsStacked: camps_stacked ?? 0,
    stunSeconds: stuns ?? 0,
  };
}

// Support: healing, wards placed, camps stacked and stun time, each against the best of the ten,
// averaged over the parts someone in the match did at all; then against the best average.
function supportScores(parts: readonly SupportParts[]): number[] {
  const keys = ['healing', 'wardsPlaced', 'campsStacked', 'stunSeconds'] as const;
  const best = Object.fromEntries(
    keys.map((key) => [key, Math.max(0, ...parts.map((p) => p[key]))]),
  ) as Record<(typeof keys)[number], number>;
  const used = keys.filter((key) => best[key] > 0);
  return parts.map((p) =>
    used.length === 0 ? 0 : used.reduce((sum, key) => sum + p[key] / best[key], 0) / used.length,
  );
}

function defaultSlot(rows: readonly Row[], side: Side, positions: Block<PositionMetrics>): number {
  if (positions.applies) {
    const pair = positions.value.pairs.find((p) => p.position === 1);
    if (pair !== undefined) return pair[side].playerSlot;
  }
  const team = rows.filter((row) => row.metrics.side === side);
  const byNetWorth = [...team].sort(
    (a, b) =>
      b.metrics.basic.netWorth - a.metrics.basic.netWorth ||
      a.metrics.playerSlot - b.metrics.playerSlot,
  );
  const mid = byNetWorth.find(
    (row) =>
      row.metrics.laning.applies &&
      !row.metrics.laning.value.roaming &&
      row.metrics.laning.value.laneRole === 2,
  );
  return (mid ?? byNetWorth[0])?.metrics.playerSlot ?? -1;
}

// Six scores per player for the radar: Farm (net worth), Damage (hero damage), Push (tower
// damage), Fight (kills plus assists over the team's kills), Survival (fewer deaths is higher)
// and Support (see supportScores). An axis some player has no value for is left out with why.
export function radarMetrics(
  match: OpenDotaMatch,
  players: readonly PlayerMetrics[],
  positions: Block<PositionMetrics>,
): Block<RadarMetrics> {
  if (players.length !== 10 || match.players.length !== 10) {
    return notApplicable(`the radar compares ten players: ${players.length}`);
  }
  const rows: Row[] = players.map((metrics, index) => ({
    metrics,
    raw: match.players[index] as OpenDotaPlayer,
  }));
  const teamKills = { radiant: 0, dire: 0 };
  for (const row of rows) teamKills[row.metrics.side] += row.metrics.basic.kills;

  const raws: Partial<Record<RadarAxis, number[]>> = {
    farm: rows.map((row) => row.metrics.basic.netWorth),
    fight: rows.map((row) => {
      const kills = teamKills[row.metrics.side];
      return kills === 0 ? 0 : (row.metrics.basic.kills + row.metrics.basic.assists) / kills;
    }),
    survival: rows.map((row) => row.metrics.basic.deaths),
  };
  const missing: RadarMetrics['missing'] = [];
  const heroDamage = rows.map((row) => row.raw.hero_damage);
  if (present(heroDamage)) raws.damage = heroDamage;
  else missing.push({ axis: 'damage', reason: 'hero damage is not in this match data' });
  const towerDamage = rows.map((row) => row.raw.tower_damage);
  if (present(towerDamage)) raws.push = towerDamage;
  else missing.push({ axis: 'push', reason: 'tower damage is not in this match data' });
  const parts = rows.map((row) => supportParts(row.raw));
  const complete = parts.filter((p): p is SupportParts => p !== null);
  const supportParsed = isParsed(match) && complete.length === parts.length;
  if (supportParsed) raws.support = supportScores(complete);
  else {
    missing.push({
      axis: 'support',
      reason: 'wards, stacks and stun time come only from a parsed replay',
    });
  }

  const axes = RADAR_AXES.filter((axis) => raws[axis] !== undefined);
  if (axes.length < RADAR_MIN_AXES) {
    return notApplicable(
      `the chart needs at least ${RADAR_MIN_AXES} axes and this match data has ${axes.length}: ${missing.map((m) => m.reason).join('; ')}`,
    );
  }
  const scored = (axis: RadarAxis, index: number): RadarValue | undefined => {
    const values = raws[axis];
    const raw = values?.[index];
    if (values === undefined || raw === undefined) return undefined;
    if (axis === 'survival') {
      const fewest = Math.min(...values);
      return { raw, score: Math.round((100 * (fewest + 1)) / (raw + 1)) };
    }
    return { raw, score: relative(raw, Math.max(...values)) };
  };

  const radarPlayers: RadarPlayer[] = rows.map((row, index) => ({
    playerSlot: row.metrics.playerSlot,
    heroId: row.metrics.heroId,
    heroName: row.metrics.heroName,
    side: row.metrics.side,
    values: Object.fromEntries(
      axes.flatMap((axis) => {
        const value = scored(axis, index);
        return value === undefined ? [] : [[axis, value]];
      }),
    ),
    support: supportParsed ? (parts[index] ?? null) : null,
  }));

  return applies({
    axes,
    missing,
    players: radarPlayers,
    defaults: {
      radiant: defaultSlot(rows, 'radiant', positions),
      dire: defaultSlot(rows, 'dire', positions),
    },
  });
}
