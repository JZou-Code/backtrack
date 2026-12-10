import type { ItemRef, MatchMetrics, Side } from './metrics.ts';

export type * from './metrics.ts';
export type * from './patches.ts';

// Every time field is an ISO 8601 string in UTC. Game times in the metrics are seconds.

export const JOB_STATUSES = [
  'queued',
  'parse_requested',
  'done',
  'done_unparsed',
  'failed',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const FINAL_JOB_STATUSES: readonly JobStatus[] = ['done', 'done_unparsed', 'failed'];

export function isFinalJobStatus(status: JobStatus): boolean {
  return FINAL_JOB_STATUSES.includes(status);
}

// Game modes whose draft OpenDota lists in the order it was made, each side's bans and picks in
// turn: Captains Mode (2) and Captains Draft (16). The draft metric explains how this was checked.
export const SEQUENCE_MODES: ReadonlySet<number> = new Set([2, 16]);

// The largest match id the API accepts. Match ids were around 9.1 billion in December 2026.
export const MAX_MATCH_ID = 100_000_000_000;

export interface SubmitMatchRequest {
  matchId: number;
}

export interface JobView {
  matchId: number;
  status: JobStatus;
  // Checks that found the OpenDota parse still pending.
  attempts: number;
  lastError: string | null;
  // Set when the job failed because OpenDota has no match with this id.
  matchNotFound: boolean;
  // Set when the job ended unparsed because the daily parse limits stopped the parse request.
  parseNotRequested: boolean;
  // null for a job that can never be tried again: open, done, or unparsed by OpenDota.
  retry: RetryView | null;
  nextCheckAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RetryView {
  allowed: boolean;
  // When it may be tried again, while it may not yet.
  retryAt: string | null;
  // Why it may not be tried yet.
  reason: string | null;
}

export interface PlayerView {
  playerSlot: number;
  side: Side;
  heroId: number;
  heroName: string;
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
}

// The stored match, with hero and item names from the constants snapshot.
export interface MatchView {
  matchId: number;
  startTime: string;
  durationSeconds: number;
  radiantWin: boolean;
  gameMode: { id: number; name: string };
  lobbyType: number;
  patchNumber: string | null;
  isParsed: boolean;
  // When the match was read from OpenDota. OpenDota computes its benchmark percentiles then.
  fetchedAt: string;
  // The patch whose constants gave the names. null when none are stored.
  constantsPatch: string | null;
  // match: the score OpenDota reports. player_kills: the sum of each side's player kills, used
  // when OpenDota reports 0 to 0 although players have kills.
  score: { radiant: number; dire: number; source: 'match' | 'player_kills' };
  players: PlayerView[];
  // Image URLs on Valve's Steam CDN, from the constants. Heroes by hero id, items by item key.
  // A hero or item the constants do not know has no entry.
  images: { heroes: Record<string, HeroImages>; items: Record<string, string> };
}

export interface HeroImages {
  // A wide portrait, 256 by 144.
  portrait: string;
  // A small square icon, 32 by 32.
  icon: string;
}

// What POST /api/matches and GET /api/matches/:matchId answer.
export interface MatchState {
  job: JobView;
  // null until the match has been fetched from OpenDota.
  match: MatchView | null;
  // null until the job has ended done or done_unparsed and the metrics are computed.
  metrics: MatchMetrics | null;
}

export interface Health {
  ok: boolean;
  // Messages waiting in the in-memory queue, delayed ones included.
  queuedMessages: number;
  workerRunning: boolean;
}

export interface ApiError {
  error: string;
  // On 429: seconds until the client may start a new lookup. The Retry-After header says the same.
  retryAfterSeconds?: number;
  // On 409 from a retry: when the job may be tried again.
  retryAt?: string;
}
export * from './review.ts';
