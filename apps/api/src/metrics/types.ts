import type { Block } from '@dota-postgame/shared';

// Raise when the shape or meaning of any metric changes. Stored metrics with a lower version are
// computed again from the stored match.
export const METRICS_VERSION = 4;

export function applies<T>(value: T): Block<T> {
  return { applies: true, value };
}

export function notApplicable(reason: string): { applies: false; reason: string } {
  return { applies: false, reason };
}

export type {
  BasicMetrics,
  Benchmark,
  Block,
  DeathBand,
  DeathMetrics,
  DeathMismatch,
  FirstBlood,
  GoldXp,
  ItemRef,
  ItemTiming,
  ItemTimingMetrics,
  LaneComparison,
  LaneMark,
  LanePair,
  LaneTotals,
  LaningMetrics,
  Lead,
  LeadMetrics,
  MatchMetrics,
  MinuteMark,
  ObjectiveMetrics,
  PlayerMetrics,
  PlayerRef,
  PlayerSeries,
  Position,
  PositionBasis,
  PositionMetrics,
  PositionPair,
  PositionPlayer,
  RadarAxis,
  RadarMetrics,
  RadarPlayer,
  RadarValue,
  Side,
  SideValues,
  SupportParts,
  Teamfight,
  TeamfightMetrics,
  TowerLoss,
  WinnerDeficit,
} from '@dota-postgame/shared';
