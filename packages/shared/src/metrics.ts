// The metrics of one match, as the API serves them and match_metrics stores them.
// Time values are game time in seconds; 0 is the horn and negative values come before it.

// Every block holds its values or the reason it does not apply.
export type Block<T> = { applies: true; value: T } | { applies: false; reason: string };

export type Side = 'radiant' | 'dire';

// A value at a minute mark of the per-minute series. Index n of a series is n:00 of game time.
export interface MinuteMark<T> {
  minute: number;
  value: Block<T>;
}

export interface ItemRef {
  id: number;
  key: string | null;
  name: string;
}

export interface BasicMetrics {
  kills: number;
  deaths: number;
  assists: number;
  lastHits: number;
  denies: number;
  goldPerMin: number;
  xpPerMin: number;
  netWorth: number;
  level: number;
  items: ItemRef[];
  backpack: ItemRef[];
  neutralItem: ItemRef | null;
  rankTier: number | null;
  accountPublic: boolean;
}

export interface LaneMark {
  lastHits: number;
  denies: number;
  // Gold earned since the start, from gold_t. Not net worth.
  gold: number;
  xp: number;
}

export interface PlayerRef {
  playerSlot: number;
  heroName: string;
}

export interface LaneTotals {
  ownPlayers: number[];
  enemyPlayers: number[];
  ownGold: number;
  enemyGold: number;
  goldDifference: number;
  ownXp: number;
  enemyXp: number;
  xpDifference: number;
}

export interface LanePair {
  opponent: PlayerRef & { netWorth: number };
  // This player minus the opponent.
  differences: MinuteMark<LaneMark>[];
}

export interface LaneComparison {
  // This player's place on its side of the lane by final net worth. 1 is the highest.
  rank: number;
  ownPlayers: number;
  enemyPlayers: number;
  // The enemy with the same rank on the other side of the lane.
  pair: Block<LanePair>;
  totalsAt10: Block<LaneTotals>;
}

export interface LaningMetrics {
  laneId: number | null;
  lane: string;
  laneRole: number | null;
  roaming: boolean;
  marks: MinuteMark<LaneMark>[];
  opponents: PlayerRef[];
  comparison: Block<LaneComparison>;
}

export interface Benchmark {
  raw: number | null;
  // Share of games on this hero the value beats, from 0 to 1.
  pct: number | null;
}

export interface ItemTiming {
  key: string;
  name: string;
  cost: number;
  // Game time in seconds of the first purchase.
  time: number;
}

export interface ItemTimingMetrics {
  costThreshold: number;
  items: ItemTiming[];
  // Purchases of item keys the constants do not know. They cannot be judged major or not.
  notInConstants: string[];
}

export interface DeathBand {
  // Game time in seconds, from inclusive, to exclusive.
  from: number;
  to: number;
  count: number;
}

export interface DeathMetrics {
  source: 'deaths_log' | 'kills_log';
  // Game time in seconds, in order. Negative means before the horn.
  times: number[];
  inFirstTenMinutes: number;
  perTenMinutes: DeathBand[];
  // The player's deaths total and how many death times were found.
  total: number;
  found: number;
  // Set when the two differ. Never hidden.
  mismatch: DeathMismatch | null;
}

export interface DeathMismatch {
  total: number;
  found: number;
  // found minus total.
  difference: number;
  // more_in_logs: the kill logs hold kills the scoreboard counts neither as deaths nor as kills,
  // such as kills Wraith King came back from with Reincarnation; the data does not say which.
  // fewer_in_logs: deaths to creeps, towers, neutrals or the fountain, which the kill logs leave
  // out; killed_by names those killers.
  kind: 'more_in_logs' | 'fewer_in_logs';
}

export interface GoldXp {
  gold: number;
  xp: number;
}

// One value per minute; index n is n:00 of game time.
export interface PlayerSeries {
  // Gold earned since the start, from gold_t. Not net worth.
  gold: number[];
  xp: number[];
}

export interface PlayerMetrics {
  playerSlot: number;
  side: Side;
  heroId: number;
  heroName: string;
  basic: BasicMetrics;
  laning: Block<LaningMetrics>;
  benchmarks: Block<Record<string, Benchmark>>;
  itemTimings: Block<ItemTimingMetrics>;
  deaths: Block<DeathMetrics>;
  goldXp: Block<MinuteMark<GoldXp>[]>;
  series: Block<PlayerSeries>;
  // Game seconds of each buyback.
  buybacks: Block<number[]>;
  runes: Block<RuneMetrics>;
  connection: Block<ConnectionMetrics>;
  damageTaken: Block<DamageTaken>;
  // Where the hero stood, one sample a second, up to 10:00, from before the horn.
  lanePositions: Block<LanePositions>;
}

export interface RunePickup {
  time: number;
  // The rune type as OpenDota logs it, 0 to 9.
  code: number;
  // null for a code OpenDota does not name.
  name: string | null;
}

export interface RuneMetrics {
  // Bottled runes are not in the log.
  pickups: RunePickup[];
}

export interface Disconnect {
  // Game seconds, which stop while the game is paused.
  from: number;
  // null when no reconnect followed before the end.
  to: number | null;
}

export interface ConnectionMetrics {
  disconnects: Disconnect[];
  // Game seconds disconnected after the horn, the end standing in for a missing reconnect.
  secondsDisconnected: number;
}

export interface DamageTaken {
  // Every source, self included.
  total: number;
  enemyHeroes: number;
  alliedHeroes: number;
  // The hero's own abilities and items, such as Armlet of Mordiggian.
  self: number;
  buildings: number;
  laneCreeps: number;
  neutrals: number;
  // Roshan and Tormentors.
  bosses: number;
  // Summons, event units and sources the log does not name.
  other: number;
  byEnemyHero: { playerSlot: number; heroName: string; amount: number }[];
}

// Map cell coordinates: x from the left, y from the bottom, about 64 to 192.
export interface MapCell {
  x: number;
  y: number;
  count: number;
}

export interface LanePositions {
  cells: MapCell[];
  samples: number;
}

export interface Lead {
  value: number;
  minute: number;
}

export interface LeadMetrics {
  // One value per minute; index n is n:00 of game time. Positive values mean Radiant is ahead.
  series: number[];
  largestRadiantLead: Lead | null;
  largestDireLead: Lead | null;
  marks: MinuteMark<number>[];
  largestSwing: { fromMinute: number; toMinute: number; change: number } | null;
  winner: WinnerDeficit;
}

// Whether the winner came back: behind by more than shareThreshold of both teams' total (gold
// earned for the net worth lead, experience for the xp lead) at some minute from fromMinute on.
export interface WinnerDeficit {
  side: Side;
  shareThreshold: number;
  fromMinute: number;
  // The winner's largest deficit at any minute, as a positive number. null when never behind.
  worstDeficit: Lead | null;
  // The winner's largest deficit as a share of the total, from fromMinute on. null when the
  // winner was never behind then, or the totals are not in the data.
  worstShare: { minute: number; value: number; total: number; share: number } | null;
  behindByMoreThanThreshold: boolean;
}

export interface SideValues {
  radiant: number;
  dire: number;
}

export interface Teamfight {
  // Game time in seconds.
  start: number;
  end: number;
  deaths: SideValues;
  gold: SideValues | null;
  xp: SideValues | null;
}

export interface TeamfightMetrics {
  count: number;
  fights: Teamfight[];
}

export interface FirstBlood {
  time: number;
  firstBloodTimeField: number | null;
  // The side of the killer. null when the objective names no player.
  side: Side | null;
  killer: PlayerRef | null;
  victim: PlayerRef | null;
}

export interface TowerLoss {
  // Game time in seconds.
  time: number;
  // 1 to 4. null when the building key has no tier.
  tier: number | null;
  // null for tier 4 towers, which stand at the base.
  lane: 'top' | 'middle' | 'bottom' | null;
}

export interface ObjectiveMetrics {
  firstBlood: FirstBlood | null;
  // The towers each side lost, in time order.
  towersLost: { radiant: TowerLoss[]; dire: TowerLoss[] };
  // Game times in seconds at which each side killed Roshan.
  roshanKills: { radiant: number[]; dire: number[] };
  leftOut: string[];
}

export type Position = 1 | 2 | 3 | 4 | 5;

// How a position was decided: the richest player of that lane role, or by net worth among the
// players left.
// How a position was decided. safe lane, middle, off lane: the richest player of that lane (1 to
// 3). support off lane, support roaming: position 4 by lane, beside support safe lane at 5.
// net worth: the lanes did not tell the players apart, so the richer took the lower number.
export type PositionBasis =
  | 'safe lane'
  | 'middle'
  | 'off lane'
  | 'support off lane'
  | 'support roaming'
  | 'support safe lane'
  | 'net worth';

export interface PositionPlayer {
  playerSlot: number;
  heroId: number;
  heroName: string;
  side: Side;
  position: Position;
  basis: PositionBasis;
  netWorth: number;
  // Experience at the end, from xp_t.
  xp: number;
  kills: number;
  deaths: number;
  assists: number;
}

export interface PositionPair {
  position: Position;
  radiant: PositionPlayer;
  dire: PositionPlayer;
  // Radiant minus Dire.
  netWorthDifference: number;
  xpDifference: number;
  // (kills + assists) / deaths, with 1 for 0 deaths.
  kdaRadiant: number;
  kdaDire: number;
}

export interface PositionMetrics {
  pairs: PositionPair[];
}

export type RadarAxis = 'farm' | 'damage' | 'push' | 'fight' | 'survival' | 'support';

// raw: the value the score comes from. score: 0 to 100 against the best of the ten players.
export interface RadarValue {
  raw: number;
  score: number;
}

export interface SupportParts {
  healing: number;
  wardsPlaced: number;
  campsStacked: number;
  stunSeconds: number;
}

export interface RadarPlayer {
  playerSlot: number;
  heroId: number;
  heroName: string;
  side: Side;
  // Only the axes in RadarMetrics.axes.
  values: Partial<Record<RadarAxis, RadarValue>>;
  // Set when the support axis applies.
  support: SupportParts | null;
}

export interface RadarMetrics {
  // The axes every player has a value for, in drawing order.
  axes: RadarAxis[];
  // Axes left out, with why.
  missing: { axis: RadarAxis; reason: string }[];
  players: RadarPlayer[];
  // The players shown first: each side's position 1, else its middle player, else its richest.
  defaults: { radiant: number; dire: number };
}

// One pick or ban, as OpenDota lists it from Valve's match details.
export interface DraftEntry {
  // OpenDota's order field, from 0.
  order: number;
  // The side that picked, or that banned in Captains Mode. null for a ban of another mode: it was
  // a ban for the whole match, from the players' nominations before the picks, not one side's ban.
  side: Side | null;
  kind: 'pick' | 'ban';
  heroId: number;
  heroName: string;
  // For a pick: a player of that side played the hero. A pick can be listed and not played.
  played: boolean;
}

export interface DraftMetrics {
  // sequence: Captains Mode, where the order is the order of the draft, bans and picks together,
  // and each ban is one side's. listed: other modes, where OpenDota lists the picks first and the
  // bans after them, so only the picks' order means anything, and the bans are the match's, from
  // the players' nominations before the picks.
  order: 'sequence' | 'listed';
  entries: DraftEntry[];
}

export interface Pause {
  // Game seconds when the pause began.
  time: number;
  // Seconds it lasted.
  seconds: number;
}

export interface PauseMetrics {
  pauses: Pause[];
  totalSeconds: number;
}

export interface Ward {
  playerSlot: number;
  side: Side;
  kind: 'observer' | 'sentry';
  // Map cell coordinates, as in MapCell.
  x: number;
  y: number;
  placed: number;
  // When it was gone. For 'not logged' the log has no end, so this is the ward's full lifetime.
  removed: number;
  ended: 'destroyed' | 'expired' | 'game end' | 'not logged';
}

export interface MapImage {
  url: string;
  // The patch the image shows the map of.
  patch: string;
}

export interface WardMetrics {
  wards: Ward[];
}

export interface MatchMetrics {
  metricsVersion: number;
  matchId: number;
  // The patch whose constants gave names and costs. null when none were stored.
  constantsPatch: string | null;
  durationSeconds: number;
  gameMode: { id: number; name: string };
  lobbyType: number;
  radiantWin: boolean;
  parsed: boolean;
  playerCount: number;
  // full: every block was attempted. basic: only the basic block, for the reason given.
  scope: Block<'full'>;
  players: PlayerMetrics[];
  netWorthLead: Block<LeadMetrics>;
  xpLead: Block<LeadMetrics>;
  teamfights: Block<TeamfightMetrics>;
  objectives: Block<ObjectiveMetrics>;
  positions: Block<PositionMetrics>;
  radar: Block<RadarMetrics>;
  draft: Block<DraftMetrics>;
  pauses: Block<PauseMetrics>;
  wards: Block<WardMetrics>;
  // The map image for this match's patch, for the ward map and the lane positions.
  map: Block<MapImage>;
}
