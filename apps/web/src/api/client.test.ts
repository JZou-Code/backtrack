import { describe, expect, it, vi } from 'vitest';
import {
  getPatch,
  getPatchChanges,
  isConflict,
  isLimited,
  listPatches,
  retryMatch,
  ApiRequestError,
  ApiUnreachableError,
  getMatch,
  isBadRequest,
  isNotFound,
  submitMatch,
  type Fetch,
} from './client.ts';

function answering(body: unknown, status = 200) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return vi.fn<Fetch>(() => Promise.resolve(new Response(text, { status })));
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}

describe('submitMatch', () => {
  it('posts the match id as JSON', async () => {
    const fetch = answering({ job: {}, match: null, metrics: null }, 201);

    await submitMatch(42, { fetch });

    const [path, init] = fetch.mock.calls[0] ?? [];
    expect(path).toBe('/api/matches');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"matchId":42}');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });
});

describe('getMatch', () => {
  it('gets the state of a match', async () => {
    const fetch = answering({ job: { status: 'done' }, match: null, metrics: null });

    const state = await getMatch(42, { fetch });

    expect(fetch.mock.calls[0]?.[0]).toBe('/api/matches/42');
    expect(state.job.status).toBe('done');
  });

  it('turns an API error body into an ApiRequestError', async () => {
    const error = await caught(
      getMatch(7, { fetch: answering({ error: 'match 7 has not been submitted' }, 404) }),
    );

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 404, message: 'match 7 has not been submitted' });
    expect(isNotFound(error)).toBe(true);
    expect(isBadRequest(error)).toBe(false);
  });

  it('reads a 400 as a bad request', async () => {
    const error = await caught(submitMatch(0, { fetch: answering({ error: 'bad' }, 400) }));

    expect(isBadRequest(error)).toBe(true);
  });

  it('treats a failed request as an unreachable API', async () => {
    const fetch = vi.fn<Fetch>(() => Promise.reject(new TypeError('fetch failed')));

    expect(await caught(getMatch(1, { fetch }))).toBeInstanceOf(ApiUnreachableError);
  });

  it('treats an error answer without an API error body as an unreachable API', async () => {
    const error = await caught(getMatch(1, { fetch: answering('', 500) }));

    expect(error).toBeInstanceOf(ApiUnreachableError);
    expect((error as Error).message).toBe('the API did not answer (HTTP 500)');
  });

  it('treats a success answer that is not JSON as an unreachable API', async () => {
    expect(await caught(getMatch(1, { fetch: answering('<html>') }))).toBeInstanceOf(
      ApiUnreachableError,
    );
  });

  it('passes an abort through unchanged', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetch = vi.fn<Fetch>(() => Promise.reject(new DOMException('aborted', 'AbortError')));

    const error = await caught(getMatch(1, { fetch, signal: controller.signal }));

    expect(error).toBeInstanceOf(DOMException);
  });
});

describe('the other calls', () => {
  it('posts a retry and gets patch changes, the patch list and one patch', async () => {
    const fetch = answering({});

    await retryMatch(42, { fetch });
    await getPatchChanges(42, { fetch });
    await listPatches({ fetch });
    await getPatch('7.41d', { fetch });

    expect(
      fetch.mock.calls.map(
        ([path, init]) => `${init?.method ?? 'GET'} ${typeof path === 'string' ? path : ''}`,
      ),
    ).toEqual([
      'POST /api/matches/42/retry',
      'GET /api/matches/42/patch-notes',
      'GET /api/patches',
      'GET /api/patches/7.41d',
    ]);
  });

  it('keeps the wait of a 429 and the time of a 409', async () => {
    const limited = await caught(
      submitMatch(1, { fetch: answering({ error: 'too many', retryAfterSeconds: 720 }, 429) }),
    );
    const conflict = await caught(
      retryMatch(1, {
        fetch: answering({ error: 'not yet', retryAt: '2026-12-08T10:10:00Z' }, 409),
      }),
    );

    expect(isLimited(limited)).toBe(true);
    expect(limited).toMatchObject({ retryAfterSeconds: 720 });
    expect(isConflict(conflict)).toBe(true);
    expect(conflict).toMatchObject({ retryAt: '2026-12-08T10:10:00Z' });
  });
});
