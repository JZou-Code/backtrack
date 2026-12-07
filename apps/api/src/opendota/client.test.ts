import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import {
  NotFoundError,
  RequestFailedError,
  RetryableError,
  UnexpectedResponseError,
  type Fetch,
} from '../http-client/index.ts';
import { OpenDotaClient, rateLimitOf, type ConstantsResource } from './client.ts';

const BASE_URL = 'https://opendota.example.test/api';
const LIMIT_HEADERS = {
  'x-rate-limit-remaining-minute': '58',
  'x-rate-limit-remaining-day': '2990',
};

async function fixtureText(name: string): Promise<string> {
  return readFile(new URL(`../../fixtures/opendota/${name}`, import.meta.url), 'utf8');
}

function answering(body: string, status = 200, headers: Record<string, string> = LIMIT_HEADERS) {
  return vi.fn<Fetch>(() => Promise.resolve(new Response(body, { status, headers })));
}

function clientWith(fetch: Fetch, apiKey: string | null = null) {
  return new OpenDotaClient({ baseUrl: BASE_URL, apiKey, fetch });
}

function calledUrl(fetch: ReturnType<typeof answering>): URL {
  const input = fetch.mock.calls[0]?.[0];
  if (!(input instanceof URL)) throw new Error('expected fetch to be called with a URL');
  return input;
}

describe('OpenDotaClient.getMatch', () => {
  it('calls GET /matches/{id} without a key when none is set', async () => {
    const fetch = answering(await fixtureText('match-parsed.json'));

    await clientWith(fetch).getMatch(9124853730);

    expect(calledUrl(fetch).href).toBe(`${BASE_URL}/matches/9124853730`);
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('GET');
  });

  it('adds the key as the api_key query parameter', async () => {
    const fetch = answering(await fixtureText('match-parsed.json'));

    await clientWith(fetch, 'test-key').getMatch(9124853730);

    expect(calledUrl(fetch).searchParams.get('api_key')).toBe('test-key');
    expect(calledUrl(fetch).pathname).toBe('/api/matches/9124853730');
  });

  it('copes with a trailing slash on the base URL', async () => {
    const fetch = answering(await fixtureText('match-parsed.json'));

    await new OpenDotaClient({ baseUrl: `${BASE_URL}/`, apiKey: null, fetch }).getMatch(9124853730);

    expect(calledUrl(fetch).href).toBe(`${BASE_URL}/matches/9124853730`);
  });

  it('returns the typed match, the body as received and the rate limit', async () => {
    const text = await fixtureText('match-parsed.json');

    const result = await clientWith(answering(text)).getMatch(9124853730);

    expect(result.match.match_id).toBe(9124853730);
    expect(result.match.players).toHaveLength(2);
    expect(result.raw).toBe(text);
    expect(result.rateLimit).toEqual({ remainingMinute: 58, remainingDay: 2990 });
  });

  it('gives null counters when the headers are missing', async () => {
    const fetch = answering(await fixtureText('match-unparsed.json'), 200, {});

    const result = await clientWith(fetch).getMatch(9124853730);

    expect(result.rateLimit).toEqual({ remainingMinute: null, remainingDay: null });
  });

  it('fails when the answer is for another match', async () => {
    const fetch = answering(await fixtureText('match-parsed.json'));

    const result = clientWith(fetch).getMatch(1);

    await expect(result).rejects.toThrow(UnexpectedResponseError);
    await expect(result).rejects.toThrow('OpenDota answered match 9124853730 when asked for 1');
  });

  it('fails when the body does not match the schema', async () => {
    const result = clientWith(answering('{"match_id":1}')).getMatch(1);

    await expect(result).rejects.toThrow(UnexpectedResponseError);
    await expect(result).rejects.toThrow(/^OpenDota match 1 does not match the schema at /);
  });

  it.each([0, -5, 1.5, Number.NaN])('refuses match id %d without calling', async (id) => {
    const fetch = answering('{}');

    await expect(clientWith(fetch).getMatch(id)).rejects.toThrow(RangeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('makes HTTP 404 a not-found error', async () => {
    const result = clientWith(answering('{"error":"Not Found"}', 404)).getMatch(1);

    await expect(result).rejects.toThrow(NotFoundError);
  });

  it('makes HTTP 429 a retryable error that carries the rate limit', async () => {
    const headers = { 'x-rate-limit-remaining-minute': '0', 'x-rate-limit-remaining-day': '2000' };
    let error: unknown;
    try {
      await clientWith(answering('{}', 429, headers)).getMatch(1);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(RetryableError);
    expect(rateLimitOf(error)).toEqual({ remainingMinute: 0, remainingDay: 2000 });
  });

  it('makes HTTP 503 retryable and HTTP 400 not', async () => {
    await expect(clientWith(answering('{}', 503)).getMatch(1)).rejects.toThrow(RetryableError);
    await expect(clientWith(answering('{}', 400)).getMatch(1)).rejects.toThrow(RequestFailedError);
  });

  it('keeps the key out of error messages', async () => {
    const result = clientWith(answering('{}', 500), 'secret-key').getMatch(1);

    await expect(result).rejects.toThrow('OpenDota GET /api/matches/1 answered HTTP 500');
  });
});

describe('OpenDotaClient.requestParse', () => {
  it('posts to /request/{match_id} and returns the job id', async () => {
    const fetch = answering('{"job":{"jobId":709702908}}');

    const result = await clientWith(fetch).requestParse(9125004713);

    expect(calledUrl(fetch).href).toBe(`${BASE_URL}/request/9125004713`);
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(result).toEqual({
      job: { jobId: 709702908 },
      rateLimit: { remainingMinute: 58, remainingDay: 2990 },
    });
  });

  it('fails when the job id is missing', async () => {
    await expect(clientWith(answering('{"job":{}}')).requestParse(1)).rejects.toThrow(
      'OpenDota parse request 1 does not match the schema at job.jobId',
    );
  });
});

describe('OpenDotaClient.getParseJob', () => {
  it('calls GET /request/{jobId}', async () => {
    const fetch = answering('null');

    await clientWith(fetch).getParseJob(709702908);

    expect(calledUrl(fetch).href).toBe(`${BASE_URL}/request/709702908`);
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('GET');
  });

  it('reads JSON null as finished', async () => {
    const result = await clientWith(answering('null')).getParseJob(709702908);

    expect(result.state).toEqual({ status: 'finished' });
    expect(result.rateLimit.remainingMinute).toBe(58);
  });

  it('reads an object as pending and keeps it', async () => {
    const result = await clientWith(answering('{"id":709702908,"attempts":1}')).getParseJob(
      709702908,
    );

    expect(result.state).toEqual({ status: 'pending', job: { id: 709702908, attempts: 1 } });
  });

  it('fails on a body that is neither null nor an object', async () => {
    await expect(clientWith(answering('"done"')).getParseJob(1)).rejects.toThrow(
      UnexpectedResponseError,
    );
  });
});

describe('OpenDotaClient.getConstants', () => {
  it.each<ConstantsResource>(['heroes', 'items', 'abilities', 'hero_abilities'])(
    'calls GET /constants/%s and returns the body as received',
    async (resource) => {
      const text = '{"1":{"id":1,"name":"npc_dota_hero_antimage"}}';
      const fetch = answering(text);

      const result = await clientWith(fetch).getConstants(resource);

      expect(calledUrl(fetch).href).toBe(`${BASE_URL}/constants/${resource}`);
      expect(result.raw).toBe(text);
      expect(result.constants).toEqual({ '1': { id: 1, name: 'npc_dota_hero_antimage' } });
      expect(result.rateLimit.remainingDay).toBe(2990);
    },
  );

  it('refuses a resource it does not know', async () => {
    const fetch = answering('{}');

    await expect(clientWith(fetch).getConstants('patch' as ConstantsResource)).rejects.toThrow(
      RangeError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails on a body that is not an object or a list', async () => {
    await expect(clientWith(answering('null')).getConstants('heroes')).rejects.toThrow(
      UnexpectedResponseError,
    );
  });
});
