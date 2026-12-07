import type { ParsePolicy } from '../config/index.ts';
import { NotFoundError, RemoteError } from '../http-client/index.ts';
import type { OpenDotaClient, RateLimit } from '../opendota/index.ts';
import type { PatchReleaseLookup } from '../patches/index.ts';
import { MAX_DELAY_SECONDS, type Clock, type Queue } from '../queue/index.ts';
import type { BlobStore } from '../storage/index.ts';
import { patchAt } from '../valve/index.ts';
import { isFinalStatus, type MatchJob, type MatchJobChanges, type MatchJobStatus } from './jobs.ts';
import {
  computeMetricsMessage,
  processMatchMessage,
  type MatchQueueMessage,
  type ProcessMatchMessage,
} from './messages.ts';
import { parseCheckDelaySeconds } from './policy.ts';
import type { MatchJobRepository, MatchRepository } from './repositories.ts';
import { matchBlobKey, toMatchRows } from './rows.ts';

export type OpenDotaMatchApi = Pick<OpenDotaClient, 'getMatch' | 'requestParse' | 'getParseJob'>;

export type ParseDecision = { allowed: true } | { allowed: false; reason: string };

// Decides whether a parse may be requested now, and counts it when it may. rateLimit is what
// OpenDota reported on the answer just before.
export interface ParseGate {
  request(now: Date, rateLimit: RateLimit | null): Promise<ParseDecision>;
}

// Requests every parse. For tests and commands that are not about limits.
export const ALWAYS_PARSE: ParseGate = { request: () => Promise.resolve({ allowed: true }) };

export interface ProcessMatchDeps {
  openDota: OpenDotaMatchApi;
  parseGate: ParseGate;
  matches: MatchRepository;
  jobs: MatchJobRepository;
  blobs: BlobStore;
  queue: Pick<Queue<MatchQueueMessage>, 'send'>;
  patches: PatchReleaseLookup;
  now: Clock;
  policy: ParsePolicy;
}

export type ProcessMatchOutcome =
  | {
      action: 'skipped';
      status: MatchJobStatus;
      reason: 'already_final' | 'not_due' | 'changed_by_another_visit';
    }
  | { action: 'finished'; status: 'done' | 'done_unparsed' | 'failed'; lastError: string | null }
  | {
      action: 'waiting';
      status: 'parse_requested';
      next: 'parse_check' | 'grace_check';
      delaySeconds: number;
    };

export const PARSE_FINISHED_WITHOUT_DATA =
  'OpenDota finished the parse job but the match still has no parsed data';

export const MATCH_NOT_FOUND = 'OpenDota has no match with this id (HTTP 404)';

type Called<T> = { ok: true; value: T } | { ok: false; reason: string };

// A retryable error is thrown again so the queue redelivers the message. Any other error fails the job.
async function call<T>(request: () => Promise<T>, notFoundReason?: string): Promise<Called<T>> {
  try {
    return { ok: true, value: await request() };
  } catch (error) {
    if (error instanceof RemoteError && error.retryable) throw error;
    if (error instanceof NotFoundError && notFoundReason !== undefined) {
      return { ok: false, reason: notFoundReason };
    }
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

// Seconds until a waiting job's next check is due, within the longest delay SQS allows.
export function secondsUntilDue(nextCheckAt: Date | null, now: Date): number {
  if (nextCheckAt === null) return 0;
  const seconds = Math.ceil((nextCheckAt.getTime() - now.getTime()) / 1000);
  return Math.min(Math.max(seconds, 0), MAX_DELAY_SECONDS);
}

function secondsAfter(time: Date, seconds: number): Date {
  return new Date(time.getTime() + seconds * 1000);
}

export async function processMatch(
  message: ProcessMatchMessage,
  deps: ProcessMatchDeps,
): Promise<ProcessMatchOutcome> {
  const { matchId } = message;
  const now = deps.now();
  const job = (await deps.jobs.get(matchId)) ?? (await deps.jobs.create(matchId, now));

  if (isFinalStatus(job.status)) {
    return { action: 'skipped', status: job.status, reason: 'already_final' };
  }
  if (job.nextCheckAt !== null && job.nextCheckAt.getTime() > now.getTime()) {
    return { action: 'skipped', status: job.status, reason: 'not_due' };
  }

  const update = async (changes: MatchJobChanges): Promise<MatchJob | null> =>
    deps.jobs.update(matchId, { status: job.status, attempts: job.attempts }, changes, now);

  const finish = async (
    status: 'done' | 'done_unparsed' | 'failed',
    lastError: string | null,
    changes: MatchJobChanges = {},
  ): Promise<ProcessMatchOutcome> => {
    const updated = await update({ ...changes, status, lastError, nextCheckAt: null });
    if (updated === null) {
      return { action: 'skipped', status: job.status, reason: 'changed_by_another_visit' };
    }
    // Metrics are computed from the stored blob, so a lost message only delays them.
    if (status !== 'failed') await deps.queue.send(computeMetricsMessage(matchId));
    return { action: 'finished', status, lastError };
  };

  // The message goes out before the job changes. If the update then fails, a redelivery repeats
  // the step, and nextCheckAt turns away the extra message.
  const wait = async (
    next: 'parse_check' | 'grace_check',
    delaySeconds: number,
    changes: MatchJobChanges,
  ): Promise<ProcessMatchOutcome> => {
    await deps.queue.send(processMatchMessage(matchId), { delaySeconds });
    const updated = await update({ ...changes, nextCheckAt: secondsAfter(now, delaySeconds) });
    return updated === null
      ? { action: 'skipped', status: job.status, reason: 'changed_by_another_visit' }
      : { action: 'waiting', status: 'parse_requested', next, delaySeconds };
  };

  // Fetches the match and stores the raw body and the rows. Returns whether it is parsed.
  const fetchAndStore = async (): Promise<
    Called<{ parsed: boolean; rateLimit: RateLimit | null }>
  > => {
    const fetched = await call(() => deps.openDota.getMatch(matchId), MATCH_NOT_FOUND);
    if (!fetched.ok) return fetched;
    const { match, raw } = fetched.value;
    const rawBlobKey = matchBlobKey(matchId);
    await deps.blobs.put(rawBlobKey, raw);
    const patch = patchAt(new Date(match.start_time * 1000), await deps.patches.list());
    const rows = toMatchRows(match, {
      rawBlobKey,
      fetchedAt: now,
      patchNumber: patch?.patchNumber ?? null,
    });
    await deps.matches.save(rows.match, rows.players);
    return { ok: true, value: { parsed: rows.match.isParsed, rateLimit: fetched.value.rateLimit } };
  };

  if (job.status === 'queued' || job.parseJobId === null) {
    const fetched = await fetchAndStore();
    if (!fetched.ok) return finish('failed', fetched.reason);
    if (fetched.value.parsed) return finish('done', null);
    const gate = await deps.parseGate.request(now, fetched.value.rateLimit);
    if (!gate.allowed) return finish('done_unparsed', gate.reason);
    const requested = await call(() => deps.openDota.requestParse(matchId));
    if (!requested.ok) return finish('failed', requested.reason);
    return wait('parse_check', parseCheckDelaySeconds(0, deps.policy), {
      status: 'parse_requested',
      parseJobId: requested.value.job.jobId,
      attempts: 0,
      parseFinishedAt: null,
    });
  }

  if (job.parseFinishedAt !== null) {
    const parsed = await fetchAndStore();
    if (!parsed.ok) return finish('failed', parsed.reason);
    return parsed.value.parsed
      ? finish('done', null)
      : finish('done_unparsed', PARSE_FINISHED_WITHOUT_DATA);
  }

  // The parse job is checked before the match: while it is pending the match is not fetched.
  const { parseJobId } = job;
  const checked = await call(() => deps.openDota.getParseJob(parseJobId));
  if (!checked.ok) return finish('failed', checked.reason);

  if (checked.value.state.status === 'pending') {
    const attempts = job.attempts + 1;
    if (attempts >= deps.policy.maxAttempts) {
      return finish(
        'done_unparsed',
        `OpenDota had not finished the parse after ${attempts} checks`,
        { attempts },
      );
    }
    return wait('parse_check', parseCheckDelaySeconds(attempts, deps.policy), { attempts });
  }

  const parsed = await fetchAndStore();
  if (!parsed.ok) return finish('failed', parsed.reason);
  if (parsed.value.parsed) return finish('done', null);
  return wait('grace_check', deps.policy.graceDelaySeconds, { parseFinishedAt: now });
}
