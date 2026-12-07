import type {
  MatchMetrics,
  MatchState,
  MatchView,
  PatchChanges,
  SubmitMatchRequest,
} from '@dota-postgame/shared';
import { ensureMatchMetrics, loadGameConstants, type MetricsDeps } from '../match-metrics/index.ts';
import {
  processMatchMessage,
  retryDecision,
  type MatchJobRepository,
  type MatchQueueMessage,
  type MatchRepository,
} from '../matches/index.ts';
import type { RetryPolicy } from '../config/index.ts';
import type { LimitDecision, NewJobLimiter } from '../cost-controls/index.ts';
import type { GameConstants } from '../metrics/index.ts';
import { matchSchema, type OpenDotaMatch } from '../opendota/index.ts';
import { lookupPatchChanges, type PatchReader } from '../patch-changes/index.ts';
import type { Queue } from '../queue/index.ts';
import { toJobView, toMatchView } from './views.ts';

export interface MatchApiDeps extends MetricsDeps {
  patches: PatchReader;
  jobs: MatchJobRepository;
  matches: MatchRepository;
  queue: Pick<Queue<MatchQueueMessage>, 'send'>;
  newJobs: NewJobLimiter;
  retryPolicy: RetryPolicy;
}

export type Refused = Extract<LimitDecision, { allowed: false }>;

export type SubmitResult =
  // created: a new job was queued. existing: the match had a job, and nothing was queued.
  | { kind: 'created' | 'existing'; state: MatchState }
  // The client has started as many new jobs as it may for now.
  | { kind: 'limited'; limit: Refused };

export type RetryResult =
  | { kind: 'retried'; state: MatchState }
  | { kind: 'not_retryable'; reason: string; retryAt: Date | null; state: MatchState }
  | { kind: 'limited'; limit: Refused };

async function readStoredMatch(matchId: number, deps: MatchApiDeps) {
  const row = await deps.matches.get(matchId);
  if (row === null) return null;
  const bytes = await deps.blobs.get(row.rawBlobKey);
  if (bytes === null) return null;
  const match = matchSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  return { row, match, constants: await loadGameConstants(deps, row.patchNumber) };
}

async function readMatchView(matchId: number, deps: MatchApiDeps): Promise<MatchView | null> {
  const stored = await readStoredMatch(matchId, deps);
  return stored === null ? null : toMatchView(stored.row, stored.match, stored.constants);
}

// The items that matter for patch notes: every player's final items, neutral item, and the major
// items the metrics found in the purchase logs.
export function matchItemIds(
  match: OpenDotaMatch,
  metrics: MatchMetrics | null,
  constants: GameConstants,
): number[] {
  const ids = new Set<number>();
  for (const player of match.players) {
    for (const id of [
      player.item_0,
      player.item_1,
      player.item_2,
      player.item_3,
      player.item_4,
      player.item_5,
      player.item_neutral,
    ]) {
      if (id !== null && id !== undefined && id > 0) ids.add(id);
    }
  }
  for (const player of metrics?.players ?? []) {
    if (!player.itemTimings.applies) continue;
    for (const item of player.itemTimings.value.items) {
      const id = constants.itemsByKey.get(item.key)?.id;
      if (id !== null && id !== undefined) ids.add(id);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

// The patch notes in force for a stored match about its heroes and items. null when the match is
// not stored yet.
export async function getMatchPatchChanges(
  matchId: number,
  deps: MatchApiDeps,
): Promise<PatchChanges | null> {
  const stored = await readStoredMatch(matchId, deps);
  if (stored === null) return null;
  const metrics = (await deps.metrics.get(matchId))?.metrics ?? null;
  // Ability ids stay the same across patches, so the match's snapshot names those of every patch
  // in force.
  const constants = await loadGameConstants(deps, stored.row.patchNumber, { abilityNames: true });
  return lookupPatchChanges(
    {
      patchNumber: stored.row.patchNumber,
      heroIds: stored.match.players.map((player) => player.hero_id),
      itemIds: matchItemIds(stored.match, metrics, constants),
    },
    deps.patches,
    constants,
  );
}

// The job, the stored match and its metrics. Stored metrics of an older version are computed
// again from the blob first. null when the match has no job.
export async function getMatchState(
  matchId: number,
  deps: MatchApiDeps,
): Promise<MatchState | null> {
  const job = await deps.jobs.get(matchId);
  if (job === null) return null;
  let metrics: MatchState['metrics'] = null;
  if (job.status === 'done' || job.status === 'done_unparsed') {
    await ensureMatchMetrics(matchId, deps);
    metrics = (await deps.metrics.get(matchId))?.metrics ?? null;
  }
  return {
    job: toJobView(job, deps.now(), deps.retryPolicy),
    match: await readMatchView(matchId, deps),
    metrics,
  };
}

async function stateOf(matchId: number, deps: MatchApiDeps): Promise<MatchState> {
  const state = await getMatchState(matchId, deps);
  if (state === null) throw new Error(`the job for match ${matchId} is missing`);
  return state;
}

// Creates the job and queues it when the match has none, if the client is under its limit for
// new jobs. A match that has a job is free to read and is never queued again here.
export async function submitMatch(
  request: SubmitMatchRequest,
  clientId: string,
  deps: MatchApiDeps,
): Promise<SubmitResult> {
  const { matchId } = request;
  let created = false;
  if ((await deps.jobs.get(matchId)) === null) {
    const decision = await deps.newJobs.take(clientId, deps.now());
    if (!decision.allowed) return { kind: 'limited', limit: decision };
    created = (await deps.jobs.insert(matchId, deps.now())) !== null;
    if (created) await deps.queue.send(processMatchMessage(matchId));
  }
  return { kind: created ? 'created' : 'existing', state: await stateOf(matchId, deps) };
}

// Runs a job that ended badly again, when the retry rule allows it now. A retry counts as a new
// job for the client's limit. null when the match has no job.
export async function retryMatch(
  matchId: number,
  clientId: string,
  deps: MatchApiDeps,
): Promise<RetryResult | null> {
  const job = await deps.jobs.get(matchId);
  if (job === null) return null;
  const now = deps.now();
  const decision = retryDecision(job, now, deps.retryPolicy);
  if (decision === null || !decision.allowed) {
    return {
      kind: 'not_retryable',
      reason: decision?.reason ?? 'this match cannot be tried again',
      retryAt: decision?.retryAt ?? null,
      state: await stateOf(matchId, deps),
    };
  }
  const limit = await deps.newJobs.take(clientId, now);
  if (!limit.allowed) return { kind: 'limited', limit };
  const reopened = await deps.jobs.reopen(
    matchId,
    { status: job.status, attempts: job.attempts },
    now,
  );
  if (reopened === null) {
    return {
      kind: 'not_retryable',
      reason: 'another request changed this match first',
      retryAt: null,
      state: await stateOf(matchId, deps),
    };
  }
  await deps.queue.send(processMatchMessage(matchId));
  return { kind: 'retried', state: await stateOf(matchId, deps) };
}
