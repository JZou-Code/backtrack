import type { RetryPolicy } from '../config/index.ts';
import type { MatchJob } from './jobs.ts';
import { MATCH_NOT_FOUND } from './process-match.ts';

export const PARSE_NOT_REQUESTED_CAP =
  "parsing was not requested because today's parse allowance is used up";
export const PARSE_NOT_REQUESTED_FLOOR =
  "parsing was not requested because OpenDota's remaining daily allowance is below the floor";

export function isParseNotRequested(lastError: string | null): boolean {
  return lastError === PARSE_NOT_REQUESTED_CAP || lastError === PARSE_NOT_REQUESTED_FLOOR;
}

export type RetryDecision =
  | { allowed: true; retryAt: null; reason: null }
  | { allowed: false; retryAt: Date; reason: string };

function after(time: Date, seconds: number): Date {
  return new Date(time.getTime() + seconds * 1000);
}

function nextUtcDay(time: Date): Date {
  return new Date(Date.UTC(time.getUTCFullYear(), time.getUTCMonth(), time.getUTCDate() + 1));
}

// When a job that ended badly may be run again. null for a job that is open, done, or unparsed
// for any reason but a parse that was not requested: those are never retried.
//   failed, OpenDota has no such match: a day after the last try. A new match can appear later;
//     a wrong id never does, so one try a day is enough.
//   failed for another reason: a short while after the last try.
//   done_unparsed because the parse was not requested: from the next UTC day, when the daily
//     allowance starts again.
export function retryDecision(job: MatchJob, now: Date, policy: RetryPolicy): RetryDecision | null {
  let retryAt: Date;
  let reason: string;
  if (job.status === 'failed' && job.lastError === MATCH_NOT_FOUND) {
    retryAt = after(job.updatedAt, policy.afterNotFoundSeconds);
    reason = 'OpenDota had no match with this id the last time it was asked';
  } else if (job.status === 'failed') {
    retryAt = after(job.updatedAt, policy.afterFailureSeconds);
    reason = 'the last try failed a short while ago';
  } else if (job.status === 'done_unparsed' && isParseNotRequested(job.lastError)) {
    retryAt = nextUtcDay(job.updatedAt);
    reason = "today's parse allowance is used up";
  } else {
    return null;
  }
  return now.getTime() >= retryAt.getTime()
    ? { allowed: true, retryAt: null, reason: null }
    : { allowed: false, retryAt, reason };
}
