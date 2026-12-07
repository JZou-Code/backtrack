import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PARSE_POLICY, type ParsePolicy } from '../config/index.ts';
import {
  NotFoundError,
  RequestFailedError,
  RetryableError,
  UnexpectedResponseError,
} from '../http-client/index.ts';
import type { MatchResult, ParseJobResult } from '../opendota/index.ts';
import { InMemoryPatchRepository } from '../patches/index.ts';
import { InMemoryQueue } from '../queue/index.ts';
import { InMemoryBlobStore } from '../storage/index.ts';
import type { PatchRelease } from '../valve/index.ts';
import { InMemoryMatchJobRepository, InMemoryMatchRepository } from './in-memory-repositories.ts';
import type { MatchJobRepository } from './repositories.ts';
import { processMatchMessage, type ProcessMatchMessage } from './messages.ts';
import {
  ALWAYS_PARSE,
  MATCH_NOT_FOUND,
  PARSE_FINISHED_WITHOUT_DATA,
  processMatch,
  secondsUntilDue,
  type OpenDotaMatchApi,
  type ParseGate,
  type ProcessMatchDeps,
  type ProcessMatchOutcome,
} from './process-match.ts';
import { fixtureMatch, fixtureText } from '../test-support/index.ts';

const MATCH_ID = 9124853730;
const PARSE_JOB_ID = 709702908;
const START = Date.parse('2026-12-07T10:00:00Z');
const RATE = { remainingMinute: 59, remainingDay: 2999 };
const PATCHES: PatchRelease[] = [
  { patchNumber: '7.42', releasedAt: new Date(1794988800 * 1000) },
  { patchNumber: '7.42a', releasedAt: new Date(1795507200 * 1000) },
];

const parsed = (): MatchResult => ({
  match: fixtureMatch('match-parsed.json'),
  raw: fixtureText('match-parsed.json'),
  rateLimit: RATE,
});
const unparsed = (): MatchResult => ({
  match: fixtureMatch('match-unparsed.json'),
  raw: fixtureText('match-unparsed.json'),
  rateLimit: RATE,
});
const pending = (): ParseJobResult => ({
  state: { status: 'pending', job: { jobId: PARSE_JOB_ID } },
  rateLimit: RATE,
});
const finished = (): ParseJobResult => ({ state: { status: 'finished' }, rateLimit: RATE });

interface HarnessOptions {
  policy?: Partial<ParsePolicy>;
  parseGate?: ParseGate;
  patches?: PatchRelease[];
  jobs?: MatchJobRepository;
}

function harness(options: HarnessOptions = {}) {
  let time = START;
  const now = () => new Date(time);
  const queue = new InMemoryQueue<ProcessMatchMessage>({ now });
  const matches = new InMemoryMatchRepository();
  const jobs = options.jobs ?? new InMemoryMatchJobRepository();
  const blobs = new InMemoryBlobStore();
  const openDota = {
    getMatch: vi.fn<OpenDotaMatchApi['getMatch']>(),
    requestParse: vi.fn<OpenDotaMatchApi['requestParse']>(() =>
      Promise.resolve({ job: { jobId: PARSE_JOB_ID }, rateLimit: RATE }),
    ),
    getParseJob: vi.fn<OpenDotaMatchApi['getParseJob']>(),
  };
  // compute_metrics messages are kept apart, so the queue holds only process_match messages.
  const metricsRequests: number[] = [];
  const deps: ProcessMatchDeps = {
    openDota,
    parseGate: options.parseGate ?? ALWAYS_PARSE,
    matches,
    jobs,
    blobs,
    queue: {
      send: (message, options) => {
        if (message.type === 'compute_metrics') {
          metricsRequests.push(message.matchId);
          return Promise.resolve();
        }
        return queue.send(message, options);
      },
    },
    patches: new InMemoryPatchRepository(options.patches ?? PATCHES),
    now,
    policy: { ...DEFAULT_PARSE_POLICY, ...options.policy },
  };

  const visit = () => processMatch(processMatchMessage(MATCH_ID), deps);

  return {
    deps,
    queue,
    metricsRequests,
    matches,
    jobs,
    blobs,
    openDota,
    now,
    visit,
    advance(seconds: number) {
      time += seconds * 1000;
    },
    // Waits for the next message as the worker would, acks it and visits.
    async next(): Promise<{ waitedSeconds: number; outcome: ProcessMatchOutcome }> {
      const due = queue.nextVisibleAt();
      if (due === null) throw new Error('the queue is empty');
      const waitedSeconds = (due.getTime() - time) / 1000;
      time = Math.max(time, due.getTime());
      const [received] = await queue.receive();
      if (received === undefined) throw new Error('nothing was due');
      expect(received.message).toEqual({ type: 'process_match', matchId: MATCH_ID });
      await queue.ack(received.receipt);
      return { waitedSeconds, outcome: await visit() };
    },
  };
}

const text = (bytes: Uint8Array | null) =>
  bytes === null ? null : new TextDecoder().decode(bytes);

describe('processMatch on a parsed match', () => {
  it('stores the raw body and the rows, and ends done on the first visit', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(parsed());

    const outcome = await h.visit();

    expect(outcome).toEqual({ action: 'finished', status: 'done', lastError: null });
    expect(await h.jobs.get(MATCH_ID)).toMatchObject({
      status: 'done',
      attempts: 0,
      parseJobId: null,
      lastError: null,
      nextCheckAt: null,
    });
    expect(text(await h.blobs.get('opendota/matches/9124853730.json'))).toBe(
      fixtureText('match-parsed.json'),
    );
    expect(await h.matches.get(MATCH_ID)).toMatchObject({
      isParsed: true,
      patchNumber: '7.42a',
      rawBlobKey: 'opendota/matches/9124853730.json',
      fetchedAt: new Date(START),
    });
    expect(await h.matches.listPlayers(MATCH_ID)).toHaveLength(2);
    expect(h.openDota.requestParse).not.toHaveBeenCalled();
    expect(h.queue.size).toBe(0);
    expect(h.metricsRequests).toEqual([MATCH_ID]);
  });

  it('leaves the patch number null when no patch is known', async () => {
    const h = harness({ patches: [] });
    h.openDota.getMatch.mockResolvedValue(parsed());

    await h.visit();

    expect((await h.matches.get(MATCH_ID))?.patchNumber).toBeNull();
  });

  it('leaves the patch number null for a match older than every known patch', async () => {
    const h = harness({
      patches: [{ patchNumber: '7.43', releasedAt: new Date('2027-01-01T00:00:00Z') }],
    });
    h.openDota.getMatch.mockResolvedValue(parsed());

    await h.visit();

    expect((await h.matches.get(MATCH_ID))?.patchNumber).toBeNull();
  });
});

describe('processMatch on an unparsed match', () => {
  it('saves the basic rows, asks for a parse and checks again after the base delay', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());

    const outcome = await h.visit();

    expect(outcome).toEqual({
      action: 'waiting',
      status: 'parse_requested',
      next: 'parse_check',
      delaySeconds: 10,
    });
    expect(h.openDota.requestParse).toHaveBeenCalledWith(MATCH_ID);
    expect(await h.jobs.get(MATCH_ID)).toMatchObject({
      status: 'parse_requested',
      parseJobId: PARSE_JOB_ID,
      attempts: 0,
      nextCheckAt: new Date(START + 10_000),
    });
    expect(await h.matches.get(MATCH_ID)).toMatchObject({ isParsed: false });
    expect((await h.matches.listPlayers(MATCH_ID))[0]?.goldT).toBeNull();
    expect(await h.blobs.exists('opendota/matches/9124853730.json')).toBe(true);
    expect(h.queue.size).toBe(1);
    expect(await h.queue.receive()).toEqual([]);
  });

  it('fetches the match once the parse job is gone, and ends done if it is parsed', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValueOnce(unparsed()).mockResolvedValueOnce(parsed());
    h.openDota.getParseJob.mockResolvedValue(finished());
    await h.visit();

    const { waitedSeconds, outcome } = await h.next();

    expect(waitedSeconds).toBe(10);
    expect(outcome).toEqual({ action: 'finished', status: 'done', lastError: null });
    expect(h.openDota.getParseJob).toHaveBeenCalledTimes(1);
    expect(h.openDota.getMatch).toHaveBeenCalledTimes(2);
    expect(await h.matches.get(MATCH_ID)).toMatchObject({ isParsed: true });
    expect((await h.matches.listPlayers(MATCH_ID))[0]?.goldT).toEqual([63, 441, 669, 910]);
    expect(text(await h.blobs.get('opendota/matches/9124853730.json'))).toBe(
      fixtureText('match-parsed.json'),
    );
    expect(h.queue.size).toBe(0);
  });

  it('backs off while the parse is pending and gives up after the most attempts', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());
    h.openDota.getParseJob.mockResolvedValue(pending());
    const first = await h.visit();
    const waits: number[] = [];
    const outcomes: ProcessMatchOutcome[] = [first];

    while (h.queue.size > 0) {
      const { waitedSeconds, outcome } = await h.next();
      waits.push(waitedSeconds);
      outcomes.push(outcome);
    }

    expect(outcomes.map((o) => (o.action === 'waiting' ? o.delaySeconds : o.action))).toEqual([
      10,
      20,
      40,
      80,
      160,
      320,
      640,
      900,
      'finished',
    ]);
    expect(waits).toEqual([10, 20, 40, 80, 160, 320, 640, 900]);
    expect(outcomes.at(-1)).toEqual({
      action: 'finished',
      status: 'done_unparsed',
      lastError: 'OpenDota had not finished the parse after 8 checks',
    });
    expect(await h.jobs.get(MATCH_ID)).toMatchObject({ status: 'done_unparsed', attempts: 8 });
    expect(h.metricsRequests).toEqual([MATCH_ID]);
    expect(h.openDota.getParseJob).toHaveBeenCalledTimes(8);
    expect(h.openDota.getParseJob).toHaveBeenCalledWith(PARSE_JOB_ID);
    expect(h.openDota.requestParse).toHaveBeenCalledTimes(1);
    expect(h.openDota.getMatch).toHaveBeenCalledTimes(1);
  });

  it('does not fetch the match while the parse is pending', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());
    h.openDota.getParseJob.mockResolvedValue(pending());
    await h.visit();
    const rowsBefore = await h.matches.get(MATCH_ID);

    const { outcome } = await h.next();

    expect(outcome).toEqual({
      action: 'waiting',
      status: 'parse_requested',
      next: 'parse_check',
      delaySeconds: 20,
    });
    expect(h.openDota.getMatch).toHaveBeenCalledTimes(1);
    expect(await h.matches.get(MATCH_ID)).toEqual(rowsBefore);
  });

  it('never waits longer than the cap', async () => {
    const h = harness({ policy: { baseDelaySeconds: 300, maxDelaySeconds: 900, maxAttempts: 5 } });
    h.openDota.getMatch.mockResolvedValue(unparsed());
    h.openDota.getParseJob.mockResolvedValue(pending());
    await h.visit();
    const waits: number[] = [];

    while (h.queue.size > 0) waits.push((await h.next()).waitedSeconds);

    expect(waits).toEqual([300, 600, 900, 900, 900]);
  });

  it('counts each pending check in attempts', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());
    h.openDota.getParseJob.mockResolvedValue(pending());
    await h.visit();

    await h.next();
    await h.next();

    expect(await h.jobs.get(MATCH_ID)).toMatchObject({
      status: 'parse_requested',
      attempts: 2,
      nextCheckAt: new Date(h.now().getTime() + 40_000),
    });
  });

  it('takes one last look after the parse job finishes, then ends done_unparsed', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());
    h.openDota.getParseJob.mockResolvedValue(finished());
    await h.visit();

    const check = await h.next();
    const finishedAt = h.now();
    const last = await h.next();

    expect(check.outcome).toEqual({
      action: 'waiting',
      status: 'parse_requested',
      next: 'grace_check',
      delaySeconds: 10,
    });
    expect(last.waitedSeconds).toBe(10);
    expect(last.outcome).toEqual({
      action: 'finished',
      status: 'done_unparsed',
      lastError: PARSE_FINISHED_WITHOUT_DATA,
    });
    expect(await h.jobs.get(MATCH_ID)).toMatchObject({
      status: 'done_unparsed',
      attempts: 0,
      parseFinishedAt: finishedAt,
      lastError: PARSE_FINISHED_WITHOUT_DATA,
    });
    expect(h.openDota.getParseJob).toHaveBeenCalledTimes(1);
    expect(h.openDota.getMatch).toHaveBeenCalledTimes(3);
    expect(h.queue.size).toBe(0);
  });

  it('ends done when the last look finds the match parsed', async () => {
    const h = harness();
    h.openDota.getMatch
      .mockResolvedValueOnce(unparsed())
      .mockResolvedValueOnce(unparsed())
      .mockResolvedValueOnce(parsed());
    h.openDota.getParseJob.mockResolvedValue(finished());
    await h.visit();
    await h.next();

    const { outcome } = await h.next();

    expect(outcome).toMatchObject({ action: 'finished', status: 'done' });
  });
});

describe('processMatch when OpenDota fails', () => {
  it('marks the job failed with the reason when the match is not found', async () => {
    const h = harness();
    h.openDota.getMatch.mockRejectedValue(
      new NotFoundError('OpenDota GET /api/matches/9124853730 answered HTTP 404', { status: 404 }),
    );

    const outcome = await h.visit();

    expect(outcome).toEqual({ action: 'finished', status: 'failed', lastError: MATCH_NOT_FOUND });
    expect(await h.jobs.get(MATCH_ID)).toMatchObject({
      status: 'failed',
      lastError: MATCH_NOT_FOUND,
    });
    expect(await h.matches.get(MATCH_ID)).toBeNull();
    expect(h.blobs.keys()).toEqual([]);
    expect(h.queue.size).toBe(0);
    expect(h.metricsRequests).toEqual([]);
  });

  it.each([
    new UnexpectedResponseError('OpenDota match 9124853730 does not match the schema at players'),
    new RequestFailedError('OpenDota GET /api/matches/9124853730 answered HTTP 400'),
    new TypeError('something else broke'),
  ])('marks the job failed on a fetch error that is not retryable: %s', async (error) => {
    const h = harness();
    h.openDota.getMatch.mockRejectedValue(error);

    expect(await h.visit()).toEqual({
      action: 'finished',
      status: 'failed',
      lastError: error.message,
    });
  });

  it('marks the job failed when the parse request is refused', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());
    h.openDota.requestParse.mockRejectedValue(
      new RequestFailedError('OpenDota POST /api/request/9124853730 answered HTTP 400'),
    );

    expect(await h.visit()).toMatchObject({ action: 'finished', status: 'failed' });
    expect(await h.matches.get(MATCH_ID)).not.toBeNull();
    expect(h.queue.size).toBe(0);
  });

  it('marks the job failed when the parse check fails for good', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());
    h.openDota.getParseJob.mockRejectedValue(new UnexpectedResponseError('bad parse job'));
    await h.visit();

    expect((await h.next()).outcome).toEqual({
      action: 'finished',
      status: 'failed',
      lastError: 'bad parse job',
    });
  });

  it('rethrows a retryable fetch error and leaves the job as it was', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());
    h.openDota.getParseJob.mockResolvedValueOnce(pending()).mockResolvedValue(finished());
    await h.visit();
    await h.next();
    const before = await h.jobs.get(MATCH_ID);
    h.advance(60);
    h.openDota.getMatch.mockRejectedValueOnce(new RetryableError('answered HTTP 429'));

    await expect(h.visit()).rejects.toThrow(RetryableError);

    expect(await h.jobs.get(MATCH_ID)).toEqual(before);
    expect(h.queue.size).toBe(1);
  });

  it('marks the job failed when the match fetch after the parse fails for good', async () => {
    const h = harness();
    h.openDota.getMatch
      .mockResolvedValueOnce(unparsed())
      .mockRejectedValueOnce(new NotFoundError('answered HTTP 404'));
    h.openDota.getParseJob.mockResolvedValue(finished());
    await h.visit();

    expect((await h.next()).outcome).toEqual({
      action: 'finished',
      status: 'failed',
      lastError: MATCH_NOT_FOUND,
    });
  });

  it('rethrows a retryable parse request error and keeps the job queued', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());
    h.openDota.requestParse.mockRejectedValueOnce(new RetryableError('answered HTTP 502'));

    await expect(h.visit()).rejects.toThrow(RetryableError);

    expect(await h.jobs.get(MATCH_ID)).toMatchObject({ status: 'queued', parseJobId: null });
    expect(h.queue.size).toBe(0);
  });

  it('rethrows a retryable parse check error and does not count it as an attempt', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());
    h.openDota.getParseJob.mockRejectedValueOnce(new RetryableError('timed out'));
    await h.visit();
    h.advance(10);

    await expect(h.visit()).rejects.toThrow(RetryableError);

    expect(await h.jobs.get(MATCH_ID)).toMatchObject({ status: 'parse_requested', attempts: 0 });
  });
});

describe('processMatch on a message it has seen before', () => {
  it.each(['done', 'done_unparsed', 'failed'] as const)(
    'does nothing for a job that is already %s',
    async (status) => {
      const h = harness();
      await h.jobs.create(MATCH_ID, h.now());
      await h.jobs.update(MATCH_ID, { status: 'queued', attempts: 0 }, { status }, h.now());

      expect(await h.visit()).toEqual({ action: 'skipped', status, reason: 'already_final' });
      expect(h.openDota.getMatch).not.toHaveBeenCalled();
      expect(h.queue.size).toBe(0);
    },
  );

  it('does nothing on a second delivery of a message that finished the job', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(parsed());
    await h.visit();

    expect(await h.visit()).toMatchObject({ action: 'skipped', reason: 'already_final' });
    expect(h.openDota.getMatch).toHaveBeenCalledTimes(1);
    expect(await h.matches.listPlayers(MATCH_ID)).toHaveLength(2);
  });

  it('does nothing for a copy of a message that arrives before the next check is due', async () => {
    const h = harness();
    h.openDota.getMatch.mockResolvedValue(unparsed());
    await h.visit();
    h.advance(5);

    expect(await h.visit()).toEqual({
      action: 'skipped',
      status: 'parse_requested',
      reason: 'not_due',
    });
    expect(h.openDota.getMatch).toHaveBeenCalledTimes(1);
    expect(h.openDota.getParseJob).not.toHaveBeenCalled();
  });

  it('stops without sending when another visit changed the job first', async () => {
    const inner = new InMemoryMatchJobRepository();
    const racing: MatchJobRepository = {
      get: (matchId) => inner.get(matchId),
      create: (matchId, now) => inner.create(matchId, now),
      insert: (matchId, now) => inner.insert(matchId, now),
      listOpen: () => inner.listOpen(),
      reopen: (matchId, expected, now) => inner.reopen(matchId, expected, now),
      update: async (matchId, expected, changes, now) => {
        await inner.update(matchId, expected, { status: 'failed', lastError: 'other' }, now);
        return inner.update(matchId, expected, changes, now);
      },
    };
    const h = harness({ jobs: racing });
    h.openDota.getMatch.mockResolvedValue(parsed());

    expect(await h.visit()).toEqual({
      action: 'skipped',
      status: 'queued',
      reason: 'changed_by_another_visit',
    });
    expect(await inner.get(MATCH_ID)).toMatchObject({ status: 'failed', lastError: 'other' });
  });

  it('asks for a parse again when a parse_requested job has no parse job id', async () => {
    const h = harness();
    await h.jobs.create(MATCH_ID, h.now());
    await h.jobs.update(
      MATCH_ID,
      { status: 'queued', attempts: 0 },
      { status: 'parse_requested' },
      h.now(),
    );
    h.openDota.getMatch.mockResolvedValue(unparsed());

    expect(await h.visit()).toMatchObject({ action: 'waiting', next: 'parse_check' });
    expect(h.openDota.requestParse).toHaveBeenCalledTimes(1);
    expect((await h.jobs.get(MATCH_ID))?.parseJobId).toBe(PARSE_JOB_ID);
  });
});

describe('secondsUntilDue', () => {
  const now = new Date('2026-12-07T10:00:00Z');

  it.each([
    [null, 0],
    [new Date('2026-12-07T09:59:00Z'), 0],
    [new Date('2026-12-07T10:00:25.500Z'), 26],
    [new Date('2026-12-07T11:00:00Z'), 900],
  ])('gives %s as %i seconds', (nextCheckAt, seconds) => {
    expect(secondsUntilDue(nextCheckAt, now)).toBe(seconds);
  });
});

describe('processMatch when a parse may not be requested', () => {
  it('asks the gate with the rate limit OpenDota just reported, and requests the parse when allowed', async () => {
    const request = vi.fn<ParseGate['request']>(() => Promise.resolve({ allowed: true }));
    const h = harness({ parseGate: { request } });
    h.openDota.getMatch.mockResolvedValue(unparsed());

    await h.visit();

    expect(request).toHaveBeenCalledWith(new Date(START), RATE);
    expect(h.openDota.requestParse).toHaveBeenCalledTimes(1);
  });

  it("keeps the basic data and ends unparsed with the gate's reason when refused", async () => {
    const h = harness({
      parseGate: { request: () => Promise.resolve({ allowed: false, reason: 'no parses left' }) },
    });
    h.openDota.getMatch.mockResolvedValue(unparsed());

    const outcome = await h.visit();

    expect(outcome).toEqual({
      action: 'finished',
      status: 'done_unparsed',
      lastError: 'no parses left',
    });
    expect(h.openDota.requestParse).not.toHaveBeenCalled();
    expect(await h.matches.get(MATCH_ID)).toMatchObject({ isParsed: false });
    expect(h.metricsRequests).toEqual([MATCH_ID]);
    expect(h.queue.size).toBe(0);
  });

  it('does not ask the gate for a match that is already parsed', async () => {
    const request = vi.fn<ParseGate['request']>();
    const h = harness({ parseGate: { request } });
    h.openDota.getMatch.mockResolvedValue(parsed());

    await h.visit();

    expect(request).not.toHaveBeenCalled();
  });
});
