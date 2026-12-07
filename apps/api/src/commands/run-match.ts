import { workHandlers, type WorkDeps, type WorkMessage } from '../app/index.ts';
import { ensureMatchMetrics, type MetricsOutcome } from '../match-metrics/index.ts';
import {
  isFinalStatus,
  processMatchMessage,
  secondsUntilDue,
  type MatchJobStatus,
  type ProcessMatchOutcome,
} from '../matches/index.ts';
import type { OpenDotaCall, RateLimit } from '../opendota/index.ts';
import type { DrainableQueue } from '../queue/index.ts';
import { runWorker, type Sleep } from '../worker/index.ts';

export interface MatchSummary {
  matchId: number;
  status: MatchJobStatus | null;
  attempts: number | null;
  lastError: string | null;
  parsed: boolean | null;
  patchNumber: string | null;
  players: number;
  blobKey: string | null;
  visits: number;
  // What happened to the stored metrics in this run.
  metrics: string;
  openDotaCalls: number;
  rateLimit: RateLimit | null;
  elapsedSeconds: number;
}

export interface CallLog {
  readonly calls: readonly OpenDotaCall[];
  readonly lastRateLimit: RateLimit | null;
}

export interface RunMatchOptions {
  matchId: number;
  deps: WorkDeps;
  queue: DrainableQueue<WorkMessage>;
  callLog: CallLog;
  sleep: Sleep;
  log: (line: string) => void;
}

export function describeOutcome(outcome: ProcessMatchOutcome): string {
  switch (outcome.action) {
    case 'skipped':
      if (outcome.reason === 'already_final') return `nothing to do, the job is ${outcome.status}`;
      if (outcome.reason === 'not_due') return 'nothing to do, this check is not due yet';
      return 'nothing to do, another visit changed the job first';
    case 'finished':
      return outcome.lastError === null
        ? outcome.status
        : `${outcome.status}: ${outcome.lastError}`;
    case 'waiting':
      return `${outcome.status}, ${outcome.next === 'grace_check' ? 'last look' : 'parse check'} in ${outcome.delaySeconds} s`;
  }
}

export function describeMetrics(outcome: MetricsOutcome): string {
  switch (outcome.action) {
    case 'computed':
      return `version ${outcome.metrics.metricsVersion} computed from the stored blob`;
    case 'current':
      return `version ${outcome.metricsVersion} already stored`;
    case 'skipped':
      return 'none, the match is not stored';
    case 'failed':
      return `failed: ${outcome.reason}`;
  }
}

export function describeCall(call: OpenDotaCall): string {
  const limit =
    call.rateLimit === null
      ? ''
      : ` (left: ${call.rateLimit.remainingMinute ?? '?'} this minute, ${call.rateLimit.remainingDay ?? '?'} today)`;
  return `OpenDota ${call.method}: ${call.outcome}${limit}`;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

export async function runMatch(options: RunMatchOptions): Promise<MatchSummary> {
  const { matchId, deps, queue, callLog, sleep, log } = options;
  const started = deps.now();
  let visits = 0;

  const existing = await deps.jobs.get(matchId);
  const delaySeconds =
    existing === null || isFinalStatus(existing.status)
      ? 0
      : secondsUntilDue(existing.nextCheckAt, started);
  await queue.send(processMatchMessage(matchId), { delaySeconds });

  await runWorker({
    queue,
    handlers: workHandlers(deps, (result) => {
      if (result.type === 'compute_metrics') log(`metrics: ${describeMetrics(result.outcome)}`);
      if (result.type !== 'process_match') return;
      visits += 1;
      log(`visit ${visits}: ${describeOutcome(result.outcome)}`);
    }),
    now: deps.now,
    sleep,
    onError: (_message, error, receiveCount) => {
      visits += 1;
      log(
        `visit ${visits}: error, the message comes back later (${receiveCount} so far): ${errorText(error)}`,
      );
    },
    onDropped: (_message, reason) => log(`message dropped: ${reason}`),
  });

  const job = await deps.jobs.get(matchId);
  // A finished job whose stored metrics are missing or older is brought up to date from the blob.
  const metrics =
    job !== null && (job.status === 'done' || job.status === 'done_unparsed')
      ? describeMetrics(await ensureMatchMetrics(matchId, deps))
      : 'none, the job is not done';
  const match = await deps.matches.get(matchId);
  const players = await deps.matches.listPlayers(matchId);
  return {
    matchId,
    status: job?.status ?? null,
    attempts: job?.attempts ?? null,
    lastError: job?.lastError ?? null,
    parsed: match?.isParsed ?? null,
    patchNumber: match?.patchNumber ?? null,
    players: players.length,
    blobKey: match?.rawBlobKey ?? null,
    visits,
    metrics,
    openDotaCalls: callLog.calls.length,
    rateLimit: callLog.lastRateLimit,
    elapsedSeconds: Math.round((deps.now().getTime() - started.getTime()) / 1000),
  };
}

export function formatSummary(summary: MatchSummary): string {
  const yesNo = (value: boolean | null) => (value === null ? 'unknown' : value ? 'yes' : 'no');
  const limit = summary.rateLimit;
  return [
    `Match ${summary.matchId}`,
    `Job status: ${summary.status ?? 'none'}`,
    `Attempts: ${summary.attempts ?? 'none'}`,
    `Last error: ${summary.lastError ?? 'none'}`,
    `Parsed: ${yesNo(summary.parsed)}`,
    `Patch: ${summary.patchNumber ?? 'not set'}`,
    `Players: ${summary.players}`,
    `Blob: ${summary.blobKey ?? 'none'}`,
    `Visits: ${summary.visits}`,
    `Metrics: ${summary.metrics}`,
    `Time: ${summary.elapsedSeconds} s`,
    `OpenDota calls: ${summary.openDotaCalls}`,
    `OpenDota calls left: ${limit?.remainingMinute ?? 'unknown'} this minute, ${limit?.remainingDay ?? 'unknown'} today`,
  ].join('\n');
}

export function exitCodeFor(summary: MatchSummary): number {
  return summary.status === 'done' || summary.status === 'done_unparsed' ? 0 : 1;
}
