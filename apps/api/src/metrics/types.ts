import type { Block } from '@backtrack/shared';

// Raise when the shape or meaning of any metric changes. Stored metrics with a lower version are
// computed again from the stored match.
export const METRICS_VERSION = 7;

export function applies<T>(value: T): Block<T> {
  return { applies: true, value };
}

export function notApplicable(reason: string): { applies: false; reason: string } {
  return { applies: false, reason };
}

export type {
  WardMetrics,
  Ward,
  RunePickup,
  RuneMetrics,
  PauseMetrics,
  Pause,
  MapImage,
  MapCell,
  LanePositions,
  Disconnect,
  DamageTaken,
  ConnectionMetrics,
  BasicMetrics,
  Benchmark,
  Block,
  DeathBand,
  DeathMetrics,
  DeathMismatch,
  DraftEntry,
  DraftMetrics,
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
} from '@backtrack/shared';
