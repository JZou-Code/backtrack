export const MATCH_JOB_STATUSES = [
  'queued',
  'parse_requested',
  'done',
  'done_unparsed',
  'failed',
] as const;
export type MatchJobStatus = (typeof MATCH_JOB_STATUSES)[number];

// One row of the match_jobs table.
export interface MatchJob {
  matchId: number;
  status: MatchJobStatus;
  parseJobId: number | null;
  // Checks that found the OpenDota parse still pending.
  attempts: number;
  lastError: string | null;
  // A visit before this time is a duplicate message and does nothing.
  nextCheckAt: Date | null;
  // When OpenDota first said the parse job was finished. Set means the grace check is under way.
  parseFinishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MatchJobChanges {
  status?: MatchJobStatus;
  parseJobId?: number | null;
  attempts?: number;
  lastError?: string | null;
  nextCheckAt?: Date | null;
  parseFinishedAt?: Date | null;
}

// The job must still be in this state for an update to apply.
export interface MatchJobExpectation {
  status: MatchJobStatus;
  attempts: number;
}

const NEXT_STATUSES: Readonly<Record<MatchJobStatus, readonly MatchJobStatus[]>> = {
  queued: ['parse_requested', 'done', 'done_unparsed', 'failed'],
  parse_requested: ['parse_requested', 'done', 'done_unparsed', 'failed'],
  done: [],
  done_unparsed: [],
  failed: [],
};

export function isFinalStatus(status: MatchJobStatus): boolean {
  return NEXT_STATUSES[status].length === 0;
}

export function canMoveJob(from: MatchJobStatus, to: MatchJobStatus): boolean {
  return NEXT_STATUSES[from].includes(to);
}

function pick<T>(change: T | undefined, current: T): T {
  return change === undefined ? current : change;
}

export function applyJobChanges(job: MatchJob, changes: MatchJobChanges, now: Date): MatchJob {
  return {
    ...job,
    status: pick(changes.status, job.status),
    parseJobId: pick(changes.parseJobId, job.parseJobId),
    attempts: pick(changes.attempts, job.attempts),
    lastError: pick(changes.lastError, job.lastError),
    nextCheckAt: pick(changes.nextCheckAt, job.nextCheckAt),
    parseFinishedAt: pick(changes.parseFinishedAt, job.parseFinishedAt),
    updatedAt: now,
  };
}

export class JobTransitionError extends Error {
  override name = 'JobTransitionError';
}

export function checkJobMove(from: MatchJobStatus, changes: MatchJobChanges): void {
  const to = changes.status ?? from;
  if (!canMoveJob(from, to)) {
    throw new JobTransitionError(`a match job cannot move from ${from} to ${to}`);
  }
}

// Only these final statuses can be reopened, and only through reopen.
export const REOPENABLE_STATUSES: readonly MatchJobStatus[] = ['failed', 'done_unparsed'];

// What a reopened job looks like: queued, with nothing left of the last run.
export const REOPEN_CHANGES = {
  status: 'queued',
  parseJobId: null,
  attempts: 0,
  lastError: null,
  nextCheckAt: null,
  parseFinishedAt: null,
} as const satisfies MatchJobChanges;
