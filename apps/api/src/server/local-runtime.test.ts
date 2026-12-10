import type { MatchState } from '@backtrack/shared';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { workHandlers, type WorkMessage } from '../app/index.ts';
import { NotFoundError } from '../http-client/index.ts';
import { METRICS_VERSION } from '../metrics/index.ts';
import type { MatchResult, ParseJobResult } from '../opendota/index.ts';
import { InMemoryQueue } from '../queue/index.ts';
import { fixtureMatch, fixtureText, inMemoryWork } from '../test-support/index.ts';
import { createLocalRuntime } from './local-runtime.ts';
import { resumeOpenJobs } from './resume.ts';

const MATCH_ID = 9124853730;
const RATE = { remainingMinute: 59, remainingDay: 2999 };

const result = (name: 'match-parsed.json' | 'match-unparsed.json'): MatchResult => ({
  match: fixtureMatch(name),
  raw: fixtureText(name),
  rateLimit: RATE,
});
const pending: ParseJobResult = { state: { status: 'pending', job: {} }, rateLimit: RATE };
const finished: ParseJobResult = { state: { status: 'finished' }, rateLimit: RATE };

function setup() {
  const work = inMemoryWork();
  work.openDotaApi.requestParse.mockResolvedValue({ job: { jobId: 7 }, rateLimit: RATE });
  const runtime = createLocalRuntime({
    deps: work.deps,
    queue: work.queue,
    sleep: () => Promise.resolve(),
    log: () => undefined,
  });
  const handlers = workHandlers(work.deps);

  // Waits for the next message as the worker would and handles it.
  async function step(): Promise<WorkMessage['type']> {
    const due = work.queue.nextVisibleAt();
    if (due === null) throw new Error('the queue is empty');
    work.advance(Math.max(0, (due.getTime() - work.now().getTime()) / 1000));
    const [received] = await work.queue.receive();
    if (received === undefined) throw new Error('nothing was due');
    const { message } = received;
    if (message.type === 'process_match') await handlers.process_match(message);
    else if (message.type === 'compute_metrics') await handlers.compute_metrics(message);
    else throw new Error(`unexpected ${message.type}`);
    await work.queue.ack(received.receipt);
    return message.type;
  }

  const get = async (): Promise<MatchState> => {
    const response = await request(runtime.app).get(`/api/matches/${MATCH_ID}`);
    expect(response.status).toBe(200);
    return response.body as MatchState;
  };

  return { work, runtime, step, get };
}

describe('POST /api/matches with the real match functions', () => {
  it('creates a queued job and queues one process_match message', async () => {
    const { work, runtime } = setup();

    const response = await request(runtime.app).post('/api/matches').send({ matchId: MATCH_ID });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      job: { matchId: MATCH_ID, status: 'queued', attempts: 0, matchNotFound: false },
      match: null,
      metrics: null,
    });
    expect(work.queue.size).toBe(1);
  });

  it('queues nothing when the same match is submitted again', async () => {
    const { work, runtime } = setup();
    await request(runtime.app).post('/api/matches').send({ matchId: MATCH_ID });

    const again = await request(runtime.app).post('/api/matches').send({ matchId: MATCH_ID });

    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ job: { status: 'queued' } });
    expect(work.queue.size).toBe(1);
  });

  it('answers 404 for a match with no job', async () => {
    const { runtime } = setup();

    const response = await request(runtime.app).get('/api/matches/5');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'match 5 has not been submitted' });
  });
});

describe('GET /api/matches/:matchId through the life of a job', () => {
  it('shows an unparsed match waiting for its parse, then parsed with metrics', async () => {
    const { work, step, get, runtime } = setup();
    work.openDotaApi.getMatch
      .mockResolvedValueOnce(result('match-unparsed.json'))
      .mockResolvedValueOnce(result('match-parsed.json'));
    work.openDotaApi.getParseJob.mockResolvedValueOnce(pending).mockResolvedValueOnce(finished);
    await request(runtime.app).post('/api/matches').send({ matchId: MATCH_ID });

    expect(await step()).toBe('process_match');
    const requested = await get();
    expect(requested.job).toMatchObject({ status: 'parse_requested', attempts: 0 });
    expect(requested.match).toMatchObject({ matchId: MATCH_ID, isParsed: false });
    expect(requested.match?.players).toHaveLength(2);
    expect(requested.metrics).toBeNull();

    await step();
    const stillPending = await get();
    expect(stillPending.job).toMatchObject({ status: 'parse_requested', attempts: 1 });
    expect(stillPending.job.nextCheckAt).not.toBeNull();

    await step();
    const done = await get();
    expect(done.job.status).toBe('done');
    expect(done.match).toMatchObject({ isParsed: true });
    expect(done.metrics).toMatchObject({ metricsVersion: METRICS_VERSION, parsed: true });

    expect(await step()).toBe('compute_metrics');
    expect(work.queue.size).toBe(0);
  });

  it('shows the basic data and the reason for a match that was never parsed', async () => {
    const { work, step, get, runtime } = setup();
    work.openDotaApi.getMatch.mockResolvedValue(result('match-unparsed.json'));
    work.openDotaApi.getParseJob.mockResolvedValue(finished);
    await request(runtime.app).post('/api/matches').send({ matchId: MATCH_ID });

    await step();
    await step();
    await step();
    const state = await get();

    expect(state.job).toMatchObject({
      status: 'done_unparsed',
      lastError: 'OpenDota finished the parse job but the match still has no parsed data',
    });
    expect(state.match?.players[0]).toMatchObject({ kills: 8, deaths: 6, assists: 14 });
    expect(state.metrics?.scope).toEqual({ applies: false, reason: 'match not parsed' });
  });

  it('marks a match OpenDota does not have as not found', async () => {
    const { work, step, get, runtime } = setup();
    work.openDotaApi.getMatch.mockRejectedValue(new NotFoundError('answered HTTP 404'));
    await request(runtime.app).post('/api/matches').send({ matchId: MATCH_ID });

    await step();
    const state = await get();

    expect(state.job).toMatchObject({ status: 'failed', matchNotFound: true });
    expect(state.match).toBeNull();
    expect(state.metrics).toBeNull();
  });

  it('computes stored metrics of an older version again before answering', async () => {
    const { work, step, get, runtime } = setup();
    work.openDotaApi.getMatch.mockResolvedValue(result('match-parsed.json'));
    await request(runtime.app).post('/api/matches').send({ matchId: MATCH_ID });
    await step();
    await step();
    const stored = await work.deps.metrics.get(MATCH_ID);
    if (stored === null) throw new Error('no metrics stored');
    await work.deps.metrics.save({
      ...stored,
      metricsVersion: METRICS_VERSION - 1,
      metrics: { ...stored.metrics, metricsVersion: METRICS_VERSION - 1 },
    });

    const state = await get();

    expect(state.metrics?.metricsVersion).toBe(METRICS_VERSION);
    expect((await work.deps.metrics.get(MATCH_ID))?.metricsVersion).toBe(METRICS_VERSION);
    expect(work.openDotaApi.getMatch).toHaveBeenCalledTimes(1);
  });

  it('names heroes and items from the stored constants', async () => {
    const { work, step, get, runtime } = setup();
    const { patches, constants, blobs } = work.deps;
    await patches.insertMissing([{ patchNumber: '7.42a', releasedAt: new Date(0) }]);
    await patches.markConstantsCaptured('7.42a', new Date(0));
    for (const [resource, body] of [
      [
        'heroes',
        { '7': { id: 7, name: 'npc_dota_hero_earthshaker', localized_name: 'Earthshaker' } },
      ],
      ['items', { blink: { id: 1, dname: 'Blink Dagger', cost: 2250 } }],
    ] as const) {
      const blobKey = `opendota/constants/7.42a/${resource}.json`;
      await blobs.put(blobKey, JSON.stringify(body));
      await constants.save({ patchNumber: '7.42a', resource, blobKey, capturedAt: new Date(0) });
    }
    work.openDotaApi.getMatch.mockResolvedValue(result('match-parsed.json'));
    await request(runtime.app).post('/api/matches').send({ matchId: MATCH_ID });
    await step();

    const state = await get();

    expect(state.match?.constantsPatch).toBe('7.42a');
    expect(state.match?.players[0]).toMatchObject({
      heroName: 'Earthshaker',
      items: [],
      neutralItem: null,
    });
  });
});

describe('resumeOpenJobs', () => {
  it('queues every open job again, held until its next check is due', async () => {
    const work = inMemoryWork();
    const { jobs } = work.deps;
    const now = work.now();
    await jobs.create(1, now);
    await jobs.create(2, now);
    await jobs.update(
      2,
      { status: 'queued', attempts: 0 },
      { status: 'parse_requested', parseJobId: 7, nextCheckAt: new Date(now.getTime() + 100_000) },
      now,
    );
    await jobs.create(3, now);
    await jobs.update(3, { status: 'queued', attempts: 0 }, { status: 'done' }, now);
    const queue = new InMemoryQueue<WorkMessage>({ now: work.now });

    const resumed = await resumeOpenJobs({ jobs, queue, now: work.now });

    expect(resumed).toEqual([1, 2]);
    expect(queue.size).toBe(2);
    const due = await queue.receive({ maxMessages: 10 });
    expect(due.map((r) => r.message)).toEqual([{ type: 'process_match', matchId: 1 }]);
    for (const r of due) await queue.ack(r.receipt);
    expect(queue.nextVisibleAt()).toEqual(new Date(now.getTime() + 100_000));
  });
});

describe('the local runtime after a restart', () => {
  it('picks up a job left in parse_requested and finishes it', async () => {
    const before = setup();
    const { work } = before;
    work.openDotaApi.getMatch
      .mockResolvedValueOnce(result('match-unparsed.json'))
      .mockResolvedValueOnce(result('match-parsed.json'));
    work.openDotaApi.getParseJob.mockResolvedValue(finished);
    await request(before.runtime.app).post('/api/matches').send({ matchId: MATCH_ID });
    await before.step();
    expect((await work.deps.jobs.get(MATCH_ID))?.status).toBe('parse_requested');

    // The process stops: its queue is gone. A new one starts with an empty queue.
    const queue = new InMemoryQueue<WorkMessage>({ now: work.now });
    const log = vi.fn<(line: string) => void>();
    const stored = async () =>
      (await work.deps.metrics.get(MATCH_ID))?.metricsVersion === METRICS_VERSION;
    // The worker sleeps when nothing is due. Its first sleep with the metrics stored means the job
    // is finished; no wait on the wall clock decides that.
    let jobDone: () => void = () => undefined;
    const idleWithMetrics = new Promise<void>((resolve) => {
      jobDone = resolve;
    });
    const after = createLocalRuntime({
      deps: { ...work.deps, queue },
      queue,
      // Moves the clock and yields to the event loop, so the test can watch.
      sleep: async (ms) => {
        if (await stored()) jobDone();
        work.advance(ms / 1000);
        await new Promise((resolve) => setTimeout(resolve, 0));
      },
      log,
      idleMs: 1000,
    });

    await after.start();
    expect(log).toHaveBeenCalledWith(`resumed 1 open jobs: ${MATCH_ID}`);
    await idleWithMetrics;
    expect(await stored()).toBe(true);
    const health = await request(after.app).get('/api/health');
    expect(health.body).toMatchObject({ ok: true, workerRunning: true });

    await after.stop();

    expect((await work.deps.jobs.get(MATCH_ID))?.status).toBe('done');
    expect(work.openDotaApi.getParseJob).toHaveBeenCalledTimes(1);
    expect((await request(after.app).get('/api/health')).body).toMatchObject({
      ok: false,
      workerRunning: false,
    });
  });
});
