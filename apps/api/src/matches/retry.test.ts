import { describe, expect, it } from 'vitest';
import { DEFAULT_RETRY_POLICY } from '../config/index.ts';
import type { MatchJob } from './jobs.ts';
import { MATCH_NOT_FOUND } from './process-match.ts';
import {
  isParseNotRequested,
  PARSE_NOT_REQUESTED_CAP,
  PARSE_NOT_REQUESTED_FLOOR,
  retryDecision,
} from './retry.ts';

const ENDED = new Date('2026-12-08T10:00:00Z');

function job(status: MatchJob['status'], lastError: string | null): MatchJob {
  return {
    matchId: 1,
    status,
    parseJobId: null,
    attempts: 0,
    lastError,
    nextCheckAt: null,
    parseFinishedAt: null,
    createdAt: ENDED,
    updatedAt: ENDED,
  };
}

const at = (iso: string) => new Date(iso);

describe('retryDecision', () => {
  it('lets a failed job run again 10 minutes after the last try', () => {
    const failed = job('failed', 'HTTP 500');

    expect(retryDecision(failed, at('2026-12-08T10:05:00Z'), DEFAULT_RETRY_POLICY)).toEqual({
      allowed: false,
      retryAt: at('2026-12-08T10:10:00Z'),
      reason: 'the last try failed a short while ago',
    });
    expect(retryDecision(failed, at('2026-12-08T10:10:00Z'), DEFAULT_RETRY_POLICY)).toEqual({
      allowed: true,
      retryAt: null,
      reason: null,
    });
  });

  it('lets a match OpenDota did not have be asked again a day later', () => {
    const notFound = job('failed', MATCH_NOT_FOUND);

    expect(retryDecision(notFound, at('2026-12-09T09:59:59Z'), DEFAULT_RETRY_POLICY)).toMatchObject(
      {
        allowed: false,
        retryAt: at('2026-12-09T10:00:00Z'),
      },
    );
    expect(retryDecision(notFound, at('2026-12-09T10:00:00Z'), DEFAULT_RETRY_POLICY)?.allowed).toBe(
      true,
    );
  });

  it('lets a match whose parse was not requested run again from the next UTC day', () => {
    for (const reason of [PARSE_NOT_REQUESTED_CAP, PARSE_NOT_REQUESTED_FLOOR]) {
      const held = job('done_unparsed', reason);

      expect(retryDecision(held, at('2026-12-08T23:59:59Z'), DEFAULT_RETRY_POLICY)).toEqual({
        allowed: false,
        retryAt: at('2026-12-09T00:00:00Z'),
        reason: "today's parse allowance is used up",
      });
      expect(retryDecision(held, at('2026-12-09T00:00:00Z'), DEFAULT_RETRY_POLICY)?.allowed).toBe(
        true,
      );
    }
  });

  it('never retries an open job, a done job, or one OpenDota could not parse', () => {
    expect(retryDecision(job('queued', null), ENDED, DEFAULT_RETRY_POLICY)).toBeNull();
    expect(retryDecision(job('parse_requested', null), ENDED, DEFAULT_RETRY_POLICY)).toBeNull();
    expect(retryDecision(job('done', null), ENDED, DEFAULT_RETRY_POLICY)).toBeNull();
    expect(
      retryDecision(
        job('done_unparsed', 'OpenDota had not finished the parse after 8 checks'),
        ENDED,
        DEFAULT_RETRY_POLICY,
      ),
    ).toBeNull();
  });

  it('knows the reasons a parse was not requested', () => {
    expect(isParseNotRequested(PARSE_NOT_REQUESTED_CAP)).toBe(true);
    expect(isParseNotRequested('HTTP 500')).toBe(false);
    expect(isParseNotRequested(null)).toBe(false);
  });
});
