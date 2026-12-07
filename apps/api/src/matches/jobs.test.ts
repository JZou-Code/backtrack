import { describe, expect, it } from 'vitest';
import {
  applyJobChanges,
  canMoveJob,
  checkJobMove,
  isFinalStatus,
  JobTransitionError,
  type MatchJob,
} from './jobs.ts';

const job: MatchJob = {
  matchId: 1,
  status: 'parse_requested',
  parseJobId: 7,
  attempts: 2,
  lastError: 'old',
  nextCheckAt: new Date('2026-12-07T10:01:00Z'),
  parseFinishedAt: null,
  createdAt: new Date('2026-12-07T10:00:00Z'),
  updatedAt: new Date('2026-12-07T10:00:30Z'),
};

describe('job statuses', () => {
  it.each([
    ['queued', false],
    ['parse_requested', false],
    ['done', true],
    ['done_unparsed', true],
    ['failed', true],
  ] as const)('%s is final: %s', (status, final) => {
    expect(isFinalStatus(status)).toBe(final);
  });
});

describe('canMoveJob', () => {
  it.each([
    ['queued', 'parse_requested', true],
    ['queued', 'done', true],
    ['queued', 'done_unparsed', true],
    ['queued', 'failed', true],
    ['queued', 'queued', false],
    ['parse_requested', 'parse_requested', true],
    ['parse_requested', 'done', true],
    ['parse_requested', 'done_unparsed', true],
    ['parse_requested', 'failed', true],
    ['parse_requested', 'queued', false],
    ['done', 'parse_requested', false],
    ['done_unparsed', 'done', false],
    ['failed', 'queued', false],
  ] as const)('%s to %s: %s', (from, to, allowed) => {
    expect(canMoveJob(from, to)).toBe(allowed);
  });
});

describe('checkJobMove', () => {
  it('treats changes without a status as staying put', () => {
    expect(() => checkJobMove('parse_requested', { attempts: 3 })).not.toThrow();
    expect(() => checkJobMove('queued', { attempts: 3 })).toThrow(
      new JobTransitionError('a match job cannot move from queued to queued'),
    );
  });
});

describe('applyJobChanges', () => {
  const now = new Date('2026-12-07T10:02:00Z');

  it('changes only the fields given and stamps updatedAt', () => {
    expect(applyJobChanges(job, { attempts: 3 }, now)).toEqual({
      ...job,
      attempts: 3,
      updatedAt: now,
    });
  });

  it('sets a field to null when given null, and leaves it when given undefined', () => {
    const changed = applyJobChanges(job, { lastError: null, nextCheckAt: undefined }, now);

    expect(changed.lastError).toBeNull();
    expect(changed.nextCheckAt).toEqual(job.nextCheckAt);
  });
});
