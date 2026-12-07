import { isRadiantPlayer, type OpenDotaMatch, type OpenDotaObjective } from '../opendota/index.ts';
import { heroName, type GameConstants } from './game-constants.ts';
import { atMinute, shortMatchReason } from './series.ts';
import {
  applies,
  notApplicable,
  type Block,
  type FirstBlood,
  type Lead,
  type LeadMetrics,
  type ObjectiveMetrics,
  type PlayerRef,
  type Side,
  type SideValues,
  type Teamfight,
  type TeamfightMetrics,
  type TowerLoss,
  type WinnerDeficit,
} from './types.ts';

export const LEAD_MINUTES = [10, 20, 30] as const;
export const SWING_WINDOW_MINUTES = 5;

// The winner came back when it was behind by more than this share of both teams' total at a
// minute from WINNER_DEFICIT_FROM_MINUTE on. A share scales with the game: 3,000 behind matters
// more at 12:00 than at 40:00. The first minutes are left out because the totals are small there
// and any small lead is a large share. docs/metrics.md shows what this flags on the stored matches.
export const WINNER_DEFICIT_SHARE = 0.1;
export const WINNER_DEFICIT_FROM_MINUTE = 10;

export interface DeficitRule {
  shareThreshold: number;
  fromMinute: number;
}

export const WINNER_DEFICIT_RULE: DeficitRule = {
  shareThreshold: WINNER_DEFICIT_SHARE,
  fromMinute: WINNER_DEFICIT_FROM_MINUTE,
};

// The winner's largest deficit as a share of the total at that minute, from rule.fromMinute on.
export function worstDeficitShare(
  series: readonly number[],
  totals: readonly number[] | null,
  radiantWin: boolean,
  rule: DeficitRule = WINNER_DEFICIT_RULE,
): WinnerDeficit['worstShare'] {
  if (totals === null) return null;
  let worst: WinnerDeficit['worstShare'] = null;
  for (const [minute, value] of series.entries()) {
    const total = totals[minute];
    if (minute < rule.fromMinute || total === undefined || total <= 0) continue;
    const deficit = radiantWin ? -value : value;
    if (deficit <= 0) continue;
    const share = deficit / total;
    if (worst === null || share > worst.share) worst = { minute, value: deficit, total, share };
  }
  return worst;
}

// series: one value per minute, positive when Radiant is ahead. totals: both teams' total at each
// minute, null when not in the data. Ties keep the earliest minute.
export function leadMetrics(
  series: readonly number[] | null | undefined,
  seriesName: string,
  radiantWin: boolean,
  totals: readonly number[] | null = null,
  rule: DeficitRule = WINNER_DEFICIT_RULE,
): Block<LeadMetrics> {
  if (series === null || series === undefined) {
    return notApplicable(`series missing: ${seriesName}`);
  }
  if (series.length === 0) return notApplicable(`series empty: ${seriesName}`);

  let radiantLead: Lead | null = null;
  let direLead: Lead | null = null;
  let worstDeficit: Lead | null = null;
  for (const [minute, value] of series.entries()) {
    if (value > 0 && (radiantLead === null || value > radiantLead.value)) {
      radiantLead = { value, minute };
    }
    if (value < 0 && (direLead === null || -value > direLead.value)) {
      direLead = { value: -value, minute };
    }
    const deficit = radiantWin ? -value : value;
    if (deficit > 0 && (worstDeficit === null || deficit > worstDeficit.value)) {
      worstDeficit = { value: deficit, minute };
    }
  }

  const worstShare = worstDeficitShare(series, totals, radiantWin, rule);

  let largestSwing: LeadMetrics['largestSwing'] = null;
  for (let from = 0; from < series.length; from += 1) {
    const last = Math.min(series.length - 1, from + SWING_WINDOW_MINUTES);
    for (let to = from + 1; to <= last; to += 1) {
      const change = (series[to] ?? 0) - (series[from] ?? 0);
      if (largestSwing === null || Math.abs(change) > Math.abs(largestSwing.change)) {
        largestSwing = { fromMinute: from, toMinute: to, change };
      }
    }
  }

  return applies({
    series: [...series],
    largestRadiantLead: radiantLead,
    largestDireLead: direLead,
    marks: LEAD_MINUTES.map((minute) => {
      const value = atMinute(series, minute);
      return {
        minute,
        value: value === null ? notApplicable(shortMatchReason(minute)) : applies(value),
      };
    }),
    largestSwing,
    winner: {
      side: radiantWin ? 'radiant' : 'dire',
      shareThreshold: rule.shareThreshold,
      fromMinute: rule.fromMinute,
      worstDeficit,
      worstShare,
      behindByMoreThanThreshold: worstShare !== null && worstShare.share > rule.shareThreshold,
    },
  });
}

function sumBySide(
  match: OpenDotaMatch,
  values: readonly (number | null | undefined)[],
): SideValues | null {
  if (values.some((value) => value === null || value === undefined)) return null;
  const sums = { radiant: 0, dire: 0 };
  for (const [index, player] of match.players.entries()) {
    const value = values[index] ?? 0;
    if (isRadiantPlayer(player)) sums.radiant += value;
    else sums.dire += value;
  }
  return sums;
}

export function teamfightMetrics(match: OpenDotaMatch): Block<TeamfightMetrics> {
  const teamfights = match.teamfights;
  if (teamfights === null || teamfights === undefined) {
    return notApplicable('teamfights missing or in an unexpected shape');
  }
  if (teamfights.some((fight) => fight.players.length !== match.players.length)) {
    return notApplicable('a teamfight lists a different number of players than the match');
  }
  const fights: Teamfight[] = teamfights.map((fight) => ({
    start: fight.start,
    end: fight.end,
    deaths: sumBySide(
      match,
      fight.players.map((player) => player.deaths ?? 0),
    ) ?? { radiant: 0, dire: 0 },
    gold: sumBySide(
      match,
      fight.players.map((player) => player.gold_delta),
    ),
    xp: sumBySide(
      match,
      fight.players.map((player) => player.xp_delta),
    ),
  }));
  return applies({ count: fights.length, fights });
}

const TOWER = /^npc_dota_(goodguys|badguys)_tower(\d)?(?:_(top|mid|bot))?/;

const TOWER_LANES = { top: 'top', mid: 'middle', bot: 'bottom' } as const;

function towerLoss(time: number, tier: string | undefined, lane: string | undefined): TowerLoss {
  return {
    time,
    tier: tier === undefined ? null : Number(tier),
    lane: lane === 'top' || lane === 'mid' || lane === 'bot' ? TOWER_LANES[lane] : null,
  };
}

function playerRef(
  match: OpenDotaMatch,
  constants: GameConstants,
  slot: number | null | undefined,
): { ref: PlayerRef; side: Side } | null {
  if (slot === null || slot === undefined) return null;
  const player = match.players.find((p) => p.player_slot === slot);
  if (player === undefined) return null;
  return {
    ref: { playerSlot: slot, heroName: heroName(constants, player.hero_id) },
    side: isRadiantPlayer(player) ? 'radiant' : 'dire',
  };
}

function firstBloodOf(
  match: OpenDotaMatch,
  constants: GameConstants,
  objective: OpenDotaObjective,
): FirstBlood {
  const killer = playerRef(match, constants, objective.player_slot);
  return {
    time: objective.time,
    firstBloodTimeField: match.first_blood_time ?? null,
    side: killer?.side ?? null,
    killer: killer?.ref ?? null,
    victim: playerRef(match, constants, objective.victim_player_slot)?.ref ?? null,
  };
}

export const OBJECTIVES_LEFT_OUT = [
  'barracks, the Ancient and other buildings',
  'who destroyed each tower; a denied tower counts as lost like any other',
  'Aegis pickups',
  'Tormentor kills',
  'courier kills',
];

export function objectiveMetrics(
  match: OpenDotaMatch,
  constants: GameConstants,
): Block<ObjectiveMetrics> {
  const objectives = match.objectives;
  if (objectives === null || objectives === undefined) {
    return notApplicable('objectives missing or in an unexpected shape');
  }
  const firstBlood = objectives.find((o) => o.type === 'CHAT_MESSAGE_FIRSTBLOOD');
  const towersLost = { radiant: [] as TowerLoss[], dire: [] as TowerLoss[] };
  const roshanKills = { radiant: [] as number[], dire: [] as number[] };
  for (const objective of objectives) {
    const key = typeof objective.key === 'string' ? objective.key : '';
    const tower = TOWER.exec(key);
    if (objective.type === 'building_kill' && tower !== null) {
      (tower[1] === 'goodguys' ? towersLost.radiant : towersLost.dire).push(
        towerLoss(objective.time, tower[2], tower[3]),
      );
    }
    if (objective.type === 'CHAT_MESSAGE_ROSHAN_KILL') {
      if (objective.team === 2) roshanKills.radiant.push(objective.time);
      if (objective.team === 3) roshanKills.dire.push(objective.time);
    }
  }
  return applies({
    firstBlood: firstBlood === undefined ? null : firstBloodOf(match, constants, firstBlood),
    towersLost,
    roshanKills,
    leftOut: OBJECTIVES_LEFT_OUT,
  });
}
