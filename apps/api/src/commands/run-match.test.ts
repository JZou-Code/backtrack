import { describe, expect, it } from 'vitest';
import { NotFoundError } from '../http-client/index.ts';
import { METRICS_VERSION } from '../metrics/index.ts';
import type { MatchResult } from '../opendota/index.ts';
import { fixtureMatch, fixtureText, inMemoryWork, TEST_START } from '../test-support/index.ts';
import {
  describeOutcome,
  exitCodeFor,
  formatSummary,
  runMatch,
  type MatchSummary,
} from './run-match.ts';

const MATCH_ID = 9124853730;
const START = TEST_START;
const RATE = { remainingMinute: 59, remainingDay: 2999 };

const result = (name: 'match-parsed.json' | 'match-unparsed.json'): MatchResult => ({
  match: fixtureMatch(name),
  raw: fixtureText(name),
  rateLimit: RATE,
});

function setup() {
  const work = inMemoryWork();
  const api = work.openDotaApi;
  api.requestParse.mockResolvedValue({
    job: { jobId: 7 },
    rateLimit: { remainingMinute: 49, remainingDay: 2989 },
  });
  const lines: string[] = [];
  const run = () =>
    runMatch({
      matchId: MATCH_ID,
      deps: work.deps,
      queue: work.queue,
      callLog: work.openDota,
      sleep: work.sleep,
      log: (line) => lines.push(line),
    });
  return { api, jobs: work.deps.jobs, lines, run, sleep: work.sleep, now: work.now, work };
}

describe('runMatch', () => {
  it('finishes a parsed match in one visit', async () => {
    const { api, run, lines } = setup();
    api.getMatch.mockResolvedValue(result('match-parsed.json'));

    const summary = await run();

    expect(summary).toEqual({
      matchId: MATCH_ID,
      status: 'done',
      attempts: 0,
      lastError: null,
      parsed: true,
      patchNumber: null,
      players: 2,
      blobKey: 'opendota/matches/9124853730.json',
      visits: 1,
      metrics: `version ${METRICS_VERSION} already stored`,
      openDotaCalls: 1,
      rateLimit: RATE,
      elapsedSeconds: 0,
    });
    expect(lines).toEqual([
      'visit 1: done',
      `metrics: version ${METRICS_VERSION} computed from the stored blob`,
    ]);
    expect(exitCodeFor(summary)).toBe(0);
  });

  it('waits for the parse with real delays and finishes when the match is parsed', async () => {
    const { api, run, lines, sleep } = setup();
    api.getMatch
      .mockResolvedValueOnce(result('match-unparsed.json'))
      .mockResolvedValueOnce(result('match-parsed.json'));
    api.getParseJob
      .mockResolvedValueOnce({ state: { status: 'pending', job: {} }, rateLimit: RATE })
      .mockResolvedValueOnce({ state: { status: 'finished' }, rateLimit: RATE });

    const summary = await run();

    expect(lines).toEqual([
      'visit 1: parse_requested, parse check in 10 s',
      'visit 2: parse_requested, parse check in 20 s',
      'visit 3: done',
      `metrics: version ${METRICS_VERSION} computed from the stored blob`,
    ]);
    expect(sleep.mock.calls).toEqual([[10_000], [20_000]]);
    expect(summary).toMatchObject({ status: 'done', attempts: 1, visits: 3, elapsedSeconds: 30 });
    expect(summary.openDotaCalls).toBe(5);
  });

  it('exits with 1 when the job fails', async () => {
    const { api, run } = setup();
    api.getMatch.mockRejectedValue(new NotFoundError('answered HTTP 404'));

    const summary = await run();

    expect(summary).toMatchObject({
      status: 'failed',
      lastError: 'OpenDota has no match with this id (HTTP 404)',
      players: 0,
    });
    expect(summary.blobKey).toBeNull();
    expect(exitCodeFor(summary)).toBe(1);
  });

  it('recomputes stored metrics of an older version from the blob, with no OpenDota call', async () => {
    const { api, run, lines, work } = setup();
    api.getMatch.mockResolvedValue(result('match-parsed.json'));
    await run();
    const stored = await work.deps.metrics.get(MATCH_ID);
    if (stored === null) throw new Error('no metrics stored');
    await work.deps.metrics.save({
      ...stored,
      metricsVersion: METRICS_VERSION - 1,
      metrics: { ...stored.metrics, metricsVersion: METRICS_VERSION - 1 },
    });
    lines.length = 0;

    const summary = await run();

    expect(summary.metrics).toBe(`version ${METRICS_VERSION} computed from the stored blob`);
    expect(api.getMatch).toHaveBeenCalledTimes(1);
    expect(work.openDota.calls).toHaveLength(1);
    expect((await work.deps.metrics.get(MATCH_ID))?.metricsVersion).toBe(METRICS_VERSION);
  });

  it('does nothing and calls nothing for a job that is already done', async () => {
    const { api, run, lines } = setup();
    api.getMatch.mockResolvedValue(result('match-parsed.json'));
    await run();
    lines.length = 0;

    const summary = await run();

    expect(lines).toEqual(['visit 1: nothing to do, the job is done']);
    expect(summary).toMatchObject({ status: 'done', players: 2, openDotaCalls: 1 });
    expect(api.getMatch).toHaveBeenCalledTimes(1);
  });

  it('holds its first message until a waiting job is due, so the visit is not turned away', async () => {
    const { api, jobs, run, sleep, now } = setup();
    await jobs.create(MATCH_ID, now());
    await jobs.update(
      MATCH_ID,
      { status: 'queued', attempts: 0 },
      { status: 'parse_requested', parseJobId: 7, nextCheckAt: new Date(START + 25_500) },
      now(),
    );
    api.getParseJob.mockResolvedValue({ state: { status: 'finished' }, rateLimit: RATE });
    api.getMatch.mockResolvedValue(result('match-parsed.json'));

    const summary = await run();

    expect(sleep).toHaveBeenCalledWith(26_000);
    expect(summary).toMatchObject({ status: 'done', visits: 1 });
  });
});

describe('describeOutcome', () => {
  it.each([
    [
      { action: 'skipped', status: 'failed', reason: 'already_final' },
      'nothing to do, the job is failed',
    ],
    [
      { action: 'skipped', status: 'parse_requested', reason: 'not_due' },
      'nothing to do, this check is not due yet',
    ],
    [
      { action: 'skipped', status: 'queued', reason: 'changed_by_another_visit' },
      'nothing to do, another visit changed the job first',
    ],
    [{ action: 'finished', status: 'done', lastError: null }, 'done'],
    [{ action: 'finished', status: 'failed', lastError: 'gone' }, 'failed: gone'],
    [
      { action: 'waiting', status: 'parse_requested', next: 'grace_check', delaySeconds: 10 },
      'parse_requested, last look in 10 s',
    ],
  ] as const)('describes %o', (outcome, text) => {
    expect(describeOutcome(outcome)).toBe(text);
  });
});

describe('formatSummary', () => {
  it('prints one line per fact', () => {
    const summary: MatchSummary = {
      matchId: 1,
      status: 'done_unparsed',
      attempts: 8,
      lastError: 'not parsed',
      parsed: false,
      patchNumber: null,
      players: 10,
      blobKey: 'opendota/matches/1.json',
      visits: 9,
      metrics: `version ${METRICS_VERSION} already stored`,
      openDotaCalls: 27,
      rateLimit: { remainingMinute: 50, remainingDay: null },
      elapsedSeconds: 2170,
    };

    expect(formatSummary(summary)).toBe(
      [
        'Match 1',
        'Job status: done_unparsed',
        'Attempts: 8',
        'Last error: not parsed',
        'Parsed: no',
        'Patch: not set',
        'Players: 10',
        'Blob: opendota/matches/1.json',
        'Visits: 9',
        `Metrics: version ${METRICS_VERSION} already stored`,
        'Time: 2170 s',
        'OpenDota calls: 27',
        'OpenDota calls left: 50 this minute, unknown today',
      ].join('\n'),
    );
    expect(exitCodeFor(summary)).toBe(0);
  });

  it('exits with 1 when the job never reached a final status', () => {
    expect(exitCodeFor({ status: 'parse_requested' } as MatchSummary)).toBe(1);
    expect(exitCodeFor({ status: null } as MatchSummary)).toBe(1);
  });
});
