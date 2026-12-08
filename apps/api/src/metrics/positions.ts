import {
  applies,
  notApplicable,
  type Block,
  type PlayerMetrics,
  type Position,
  type PositionBasis,
  type PositionMetrics,
  type PositionPlayer,
  type Side,
} from './types.ts';

// The cores come from the lane role OpenDota gives each player: the richest safe lane player is
// position 1, the richest middle player 2, the richest off lane player 3. Roaming and jungle
// players have no core role. Of the two players left, the one in the off lane is 4 and the one in
// the safe lane is 5, as is the usual convention; a roaming or jungle player is 4 beside a safe lane
// 5. When the lanes do not tell them apart (the same lane, both roaming, one in the middle, or off
// lane beside roaming), or a core lane had no one, the open positions go by net worth, highest
// first, and the basis says so.
const CORES: readonly { position: Position; laneRole: number; basis: PositionBasis }[] = [
  { position: 1, laneRole: 1, basis: 'safe lane' },
  { position: 2, laneRole: 2, basis: 'middle' },
  { position: 3, laneRole: 3, basis: 'off lane' },
];

const POSITIONS: readonly Position[] = [1, 2, 3, 4, 5];

function byNetWorth(a: PlayerMetrics, b: PlayerMetrics): number {
  return b.basic.netWorth - a.basic.netWorth || a.playerSlot - b.playerSlot;
}

function laneRoleOf(player: PlayerMetrics): number | null {
  if (!player.laning.applies || player.laning.value.roaming) return null;
  return player.laning.value.laneRole;
}

function finalXp(player: PlayerMetrics): number {
  return player.series.applies ? (player.series.value.xp.at(-1) ?? 0) : 0;
}

function toPositionPlayer(
  player: PlayerMetrics,
  position: Position,
  basis: PositionBasis,
): PositionPlayer {
  return {
    playerSlot: player.playerSlot,
    heroId: player.heroId,
    heroName: player.heroName,
    side: player.side,
    position,
    basis,
    netWorth: player.basic.netWorth,
    xp: finalXp(player),
    kills: player.basic.kills,
    deaths: player.basic.deaths,
    assists: player.basic.assists,
  };
}

type LaneKind = 'safe' | 'middle' | 'off' | 'roaming';

function laneKind(player: PlayerMetrics): LaneKind | null {
  if (!player.laning.applies) return null;
  if (player.laning.value.roaming) return 'roaming';
  switch (player.laning.value.laneRole) {
    case 1:
      return 'safe';
    case 2:
      return 'middle';
    case 3:
      return 'off';
    case 4:
      return 'roaming';
    default:
      return null;
  }
}

// Positions 4 and 5 from the lanes of the two players left, or null when the lanes do not decide.
function supportsByLane(
  a: PlayerMetrics,
  b: PlayerMetrics,
): [PositionPlayer, PositionPlayer] | null {
  for (const [four, five] of [
    [a, b],
    [b, a],
  ] as const) {
    if (laneKind(five) !== 'safe') continue;
    const kind = laneKind(four);
    if (kind === 'off') {
      return [
        toPositionPlayer(four, 4, 'support off lane'),
        toPositionPlayer(five, 5, 'support safe lane'),
      ];
    }
    if (kind === 'roaming') {
      return [
        toPositionPlayer(four, 4, 'support roaming'),
        toPositionPlayer(five, 5, 'support safe lane'),
      ];
    }
  }
  return null;
}

// Positions 1 to 5 of one team. Expects the five players of that team.
export function teamPositions(players: readonly PlayerMetrics[]): PositionPlayer[] {
  const left = [...players].sort(byNetWorth);
  const assigned: PositionPlayer[] = [];
  for (const core of CORES) {
    const richest = left.find((player) => laneRoleOf(player) === core.laneRole);
    if (richest === undefined) continue;
    left.splice(left.indexOf(richest), 1);
    assigned.push(toPositionPlayer(richest, core.position, core.basis));
  }
  const open = POSITIONS.filter((position) => !assigned.some((p) => p.position === position));
  const [first, second] = left;
  const byLane =
    open.length === 2 &&
    open[0] === 4 &&
    open[1] === 5 &&
    first !== undefined &&
    second !== undefined
      ? supportsByLane(first, second)
      : null;
  if (byLane !== null) {
    assigned.push(...byLane);
  } else {
    open.forEach((position, index) => {
      const player = left[index];
      if (player !== undefined) assigned.push(toPositionPlayer(player, position, 'net worth'));
    });
  }
  return assigned.sort((a, b) => a.position - b.position);
}

function kda(player: PositionPlayer): number {
  return (player.kills + player.assists) / Math.max(1, player.deaths);
}

// Radiant position N beside Dire position N. Needs five players a side, each with a lane from
// the parsed replay and a final experience value.
export function positionMetrics(players: readonly PlayerMetrics[]): Block<PositionMetrics> {
  const side = (s: Side) => players.filter((player) => player.side === s);
  const radiant = side('radiant');
  const dire = side('dire');
  if (radiant.length !== 5 || dire.length !== 5) {
    return notApplicable(
      `positions need five players a side: ${radiant.length} and ${dire.length}`,
    );
  }
  const withoutLane = players.filter(
    (player) => !player.laning.applies || player.laning.value.laneRole === null,
  ).length;
  if (withoutLane > 0) return notApplicable(`lane role missing for ${withoutLane} of 10 players`);
  const withoutXp = players.filter((player) => !player.series.applies).length;
  if (withoutXp > 0)
    return notApplicable(`experience series missing for ${withoutXp} of 10 players`);
  const radiantPositions = teamPositions(radiant);
  const direPositions = teamPositions(dire);
  return applies({
    pairs: POSITIONS.flatMap((position) => {
      const r = radiantPositions.find((p) => p.position === position);
      const d = direPositions.find((p) => p.position === position);
      if (r === undefined || d === undefined) return [];
      return [
        {
          position,
          radiant: r,
          dire: d,
          netWorthDifference: r.netWorth - d.netWorth,
          xpDifference: r.xp - d.xp,
          kdaRadiant: kda(r),
          kdaDire: kda(d),
        },
      ];
    }),
  });
}
