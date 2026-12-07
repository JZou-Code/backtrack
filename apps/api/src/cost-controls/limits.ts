import type { CostLimits } from '../config/index.ts';
import {
  PARSE_NOT_REQUESTED_CAP,
  PARSE_NOT_REQUESTED_FLOOR,
  type ParseGate,
} from '../matches/index.ts';
import type { RateLimit } from '../opendota/index.ts';
import type { CounterStore } from './counters.ts';

const DAY_SECONDS = 86400;

// Refuses a parse while OpenDota's remaining daily calls, from the last answer, are below the
// floor, or when today's parses across all clients are used up; otherwise counts it. A rate limit
// with no daily figure does not stop a parse.
export function createParseGate(
  store: CounterStore,
  limits: Pick<CostLimits, 'parsesPerDay' | 'openDotaDailyFloor'>,
): ParseGate {
  return {
    async request(now: Date, rateLimit: RateLimit | null) {
      const remaining = rateLimit?.remainingDay ?? null;
      if (remaining !== null && remaining < limits.openDotaDailyFloor) {
        return { allowed: false, reason: PARSE_NOT_REQUESTED_FLOOR };
      }
      const taken = await store.take('parse-requests', limits.parsesPerDay, DAY_SECONDS, now);
      return taken.allowed
        ? { allowed: true }
        : { allowed: false, reason: PARSE_NOT_REQUESTED_CAP };
    },
  };
}

export type LimitDecision =
  | { allowed: true }
  | { allowed: false; limit: number; windowSeconds: number; retryAfterSeconds: number };

export interface NewJobLimiter {
  // Counts one new job for the client when it is under its limit.
  take(clientId: string, now: Date): Promise<LimitDecision>;
}

export function createNewJobLimiter(
  store: CounterStore,
  limits: Pick<CostLimits, 'newJobsPerClient' | 'newJobsWindowSeconds'>,
): NewJobLimiter {
  return {
    async take(clientId, now) {
      const taken = await store.take(
        `new-jobs:${clientId}`,
        limits.newJobsPerClient,
        limits.newJobsWindowSeconds,
        now,
      );
      if (taken.allowed) return { allowed: true };
      return {
        allowed: false,
        limit: limits.newJobsPerClient,
        windowSeconds: limits.newJobsWindowSeconds,
        retryAfterSeconds: Math.max(1, Math.ceil((taken.resetAt.getTime() - now.getTime()) / 1000)),
      };
    },
  };
}

// Never refuses. For commands and tests that are not about limits.
export const ALLOW_ALL_JOBS: NewJobLimiter = { take: () => Promise.resolve({ allowed: true }) };
