import type { MatchState, PatchChanges, PatchList, PatchPage } from '@backtrack/shared';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { Refused } from '../match-api/index.ts';
import { createApp, type MatchService, type PatchService } from './app.ts';

const state: MatchState = {
  job: {
    matchId: 42,
    status: 'queued',
    attempts: 0,
    lastError: null,
    matchNotFound: false,
    parseNotRequested: false,
    retry: null,
    nextCheckAt: null,
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
  },
  match: null,
  metrics: null,
};

const changes: PatchChanges = {
  patchNumber: '7.41d',
  version: '7.41',
  reason: null,
  heroIds: [1],
  itemIds: [],
  patches: [],
};

const list: PatchList = { patches: [] };

const page: PatchPage = {
  patch: {
    patchNumber: '7.41d',
    version: '7.41',
    releasedAt: '2026-06-04T00:00:00.000Z',
    notesStatus: 'loaded',
    noteCount: 0,
  },
  notes: [],
  images: { heroes: {}, items: {} },
};

const unavailable = { status: 'unavailable' as const, reason: 'not parsed' };
const unsupported = { status: 'unsupported' as const, message: 'Free questions come later.' };

const limited: Refused = { allowed: false, limit: 10, windowSeconds: 3600, retryAfterSeconds: 720 };

function appWith(service: Partial<MatchService> = {}, patchService: Partial<PatchService> = {}) {
  const submit = vi.fn<MatchService['submit']>(() =>
    Promise.resolve({ kind: 'created' as const, state }),
  );
  const get = vi.fn<MatchService['get']>(() => Promise.resolve(state));
  const retry = vi.fn<MatchService['retry']>(() =>
    Promise.resolve({ kind: 'retried' as const, state }),
  );
  const patchNotes = vi.fn<MatchService['patchNotes']>(() => Promise.resolve(changes));
  const review = vi.fn<MatchService['review']>(() =>
    Promise.resolve({ kind: 'ok' as const, response: unavailable }),
  );
  const answer = vi.fn<MatchService['answer']>(() =>
    Promise.resolve({ kind: 'ok' as const, reply: unsupported }),
  );
  const listPatches = vi.fn<PatchService['list']>(() => Promise.resolve(list));
  const getPatch = vi.fn<PatchService['get']>(() => Promise.resolve(page));
  const app = createApp({
    matches: { submit, get, retry, patchNotes, review, answer, ...service },
    patches: { list: listPatches, get: getPatch, ...patchService },
    health: () => ({ ok: true, queuedMessages: 3, workerRunning: true }),
  });
  return { app, submit, get, retry, patchNotes, review, answer, getPatch };
}

const INVALID = 'matchId must be a whole number from 1 to 100000000000';

describe('GET /api/health', () => {
  it('answers the health body', async () => {
    const response = await request(appWith().app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true, queuedMessages: 3, workerRunning: true });
  });
});

describe('POST /api/matches', () => {
  it('submits a valid match id for the client and answers 201 when the job is new', async () => {
    const { app, submit } = appWith();

    const response = await request(app).post('/api/matches').send({ matchId: 42 });

    expect(response.status).toBe(201);
    expect(response.body).toEqual(state);
    expect(submit).toHaveBeenCalledWith({ matchId: 42 }, expect.stringMatching(/^ip:/));
  });

  it('answers 200 when the match already had a job', async () => {
    const { app } = appWith({
      submit: () => Promise.resolve({ kind: 'existing', state }),
    });

    expect((await request(app).post('/api/matches').send({ matchId: 42 })).status).toBe(200);
  });

  it('answers 429 with Retry-After and a clear body when the client is over its limit', async () => {
    const { app } = appWith({ submit: () => Promise.resolve({ kind: 'limited', limit: limited }) });

    const response = await request(app).post('/api/matches').send({ matchId: 42 });

    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('720');
    expect(response.body).toEqual({
      error:
        'this address has started 10 new match lookups in the last 60 minutes, the most allowed. Matches already looked up can still be read.',
      retryAfterSeconds: 720,
    });
  });

  it.each([
    [{}],
    [{ matchId: '42' }],
    [{ matchId: 0 }],
    [{ matchId: -1 }],
    [{ matchId: 1.5 }],
    [{ matchId: 100_000_000_001 }],
    [{ matchId: null }],
    [[42]],
  ])('refuses the body %j with 400', async (body) => {
    const { app, submit } = appWith();

    const response = await request(app).post('/api/matches').send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: INVALID });
    expect(submit).not.toHaveBeenCalled();
  });

  it('refuses a body that is not JSON, or larger than 1 kB', async () => {
    const broken = await request(appWith().app)
      .post('/api/matches')
      .set('Content-Type', 'application/json')
      .send('{"matchId":');
    const large = await request(appWith().app)
      .post('/api/matches')
      .send({ matchId: 42, padding: 'x'.repeat(2000) });

    expect([broken.status, large.status]).toEqual([400, 413]);
    expect(broken.body).toEqual({ error: 'the request body could not be read' });
  });
});

describe('POST /api/matches/:matchId/retry', () => {
  it('runs the job again for the client and answers the state', async () => {
    const { app, retry } = appWith();

    const response = await request(app).post('/api/matches/42/retry');

    expect(response.status).toBe(200);
    expect(response.body).toEqual(state);
    expect(retry).toHaveBeenCalledWith(42, expect.stringMatching(/^ip:/));
  });

  it('answers 409 with the reason and the time when the job may not be retried yet', async () => {
    const { app } = appWith({
      retry: () =>
        Promise.resolve({
          kind: 'not_retryable',
          reason: 'the last try failed a short while ago',
          retryAt: new Date('2026-12-08T10:10:00Z'),
          state,
        }),
    });

    const response = await request(app).post('/api/matches/42/retry');

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: 'the last try failed a short while ago',
      retryAt: '2026-12-08T10:10:00.000Z',
    });
  });

  it('answers 429 over the limit, 404 for a match with no job and 400 for a bad id', async () => {
    const limitedApp = appWith({
      retry: () => Promise.resolve({ kind: 'limited', limit: limited }),
    });
    const missingApp = appWith({ retry: () => Promise.resolve(null) });

    expect((await request(limitedApp.app).post('/api/matches/42/retry')).status).toBe(429);
    expect((await request(missingApp.app).post('/api/matches/42/retry')).body).toEqual({
      error: 'match 42 has not been submitted',
    });
    expect((await request(appWith().app).post('/api/matches/abc/retry')).status).toBe(400);
  });
});

describe('GET /api/matches/:matchId', () => {
  it('answers the state of a submitted match', async () => {
    const { app, get } = appWith();

    const response = await request(app).get('/api/matches/42');

    expect(response.status).toBe(200);
    expect(response.body).toEqual(state);
    expect(get).toHaveBeenCalledWith(42);
  });

  it('answers 404 for a match that was never submitted', async () => {
    const response = await request(appWith({ get: () => Promise.resolve(null) }).app).get(
      '/api/matches/7',
    );

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'match 7 has not been submitted' });
  });

  it.each(['abc', '0', '1e3', '12.0', '-5', '100000000001', '1234567890123'])(
    'refuses the id %s with 400',
    async (id) => {
      const response = await request(appWith().app).get(`/api/matches/${id}`);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: INVALID });
    },
  );
});

describe('GET /api/matches/:matchId/review', () => {
  it('answers the review of the match, or of the player named', async () => {
    const { app, review } = appWith();

    const plain = await request(app).get('/api/matches/42/review');
    const forPlayer = await request(app).get('/api/matches/42/review?player=128');

    expect(plain.status).toBe(200);
    expect(plain.body).toEqual(unavailable);
    expect(forPlayer.status).toBe(200);
    expect(review.mock.calls).toEqual([
      [42, null, expect.stringMatching(/^ip:/)],
      [42, 128, expect.stringMatching(/^ip:/)],
    ]);
  });

  it('answers 400 for a player that is not a slot or not in the match, 404 when not stored', async () => {
    const { app } = appWith({
      review: (_id, slot) =>
        Promise.resolve(
          slot === 7
            ? { kind: 'bad_player' as const, message: 'match 42 has no player in slot 7' }
            : { kind: 'not_found' as const },
        ),
    });

    expect((await request(app).get('/api/matches/42/review?player=x')).status).toBe(400);
    expect((await request(app).get('/api/matches/42/review?player=7')).body).toEqual({
      error: 'match 42 has no player in slot 7',
    });
    expect((await request(app).get('/api/matches/42/review')).status).toBe(404);
  });
});

describe('POST /api/matches/:matchId/review/questions', () => {
  it('passes a well formed question on and answers the reply', async () => {
    const { app, answer } = appWith();
    const body = { playerSlot: 2, questionId: 'lane', text: 'How did my lane go?' };

    const response = await request(app).post('/api/matches/42/review/questions').send(body);

    expect(response.status).toBe(200);
    expect(response.body).toEqual(unsupported);
    expect(answer).toHaveBeenCalledWith(42, body, expect.stringMatching(/^ip:/));
  });

  it('answers 400 for a body without text', async () => {
    const { app, answer } = appWith();

    const response = await request(app)
      .post('/api/matches/42/review/questions')
      .send({ playerSlot: 2, questionId: null, text: '' });

    expect(response.status).toBe(400);
    expect(answer).not.toHaveBeenCalled();
  });
});

describe('GET /api/matches/:matchId/patch-notes', () => {
  it('answers the patch changes of a stored match', async () => {
    const { app, patchNotes } = appWith();

    const response = await request(app).get('/api/matches/42/patch-notes');

    expect(response.status).toBe(200);
    expect(response.body).toEqual(changes);
    expect(patchNotes).toHaveBeenCalledWith(42);
  });

  it('answers 404 for a match that is not stored and 400 for a bad id', async () => {
    const { app } = appWith({ patchNotes: () => Promise.resolve(null) });

    expect((await request(app).get('/api/matches/42/patch-notes')).body).toEqual({
      error: 'match 42 is not stored yet',
    });
    expect((await request(app).get('/api/matches/x/patch-notes')).status).toBe(400);
  });
});

describe('patches', () => {
  it('lists the patches', async () => {
    const response = await request(appWith().app).get('/api/patches');

    expect(response.status).toBe(200);
    expect(response.body).toEqual(list);
  });

  it('answers one patch', async () => {
    const { app, getPatch } = appWith();

    const response = await request(app).get('/api/patches/7.41d');

    expect(response.status).toBe(200);
    expect(response.body).toEqual(page);
    expect(getPatch).toHaveBeenCalledWith('7.41d');
  });

  it('answers 404 for a patch it does not have and 400 for something that is not a patch number', async () => {
    const { app } = appWith({}, { get: () => Promise.resolve(null) });

    expect((await request(app).get('/api/patches/7.99')).body).toEqual({
      error: 'there is no patch 7.99',
    });
    expect((await request(app).get('/api/patches/drop%20table')).status).toBe(400);
  });
});

describe('errors', () => {
  it('answers a failure inside a handler with 500 and the error body', async () => {
    const log = vi.fn();
    const failing = () => Promise.reject(new Error('database down'));
    const app = createApp({
      matches: {
        submit: failing,
        get: failing,
        retry: failing,
        patchNotes: failing,
        review: failing,
        answer: failing,
      },
      patches: { list: failing, get: failing },
      health: () => ({ ok: true, queuedMessages: 0, workerRunning: true }),
      log,
    });

    const response = await request(app).get('/api/matches/42');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'the API failed' });
    expect(log).toHaveBeenCalledWith('request failed: database down');
  });

  it('answers an unknown API route with 404 and the error body', async () => {
    const response = await request(appWith().app).get('/api/nothing');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'no such API route' });
  });
});
