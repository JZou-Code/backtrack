import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  NotFoundError,
  RequestFailedError,
  RetryableError,
  UnexpectedResponseError,
} from './errors.ts';
import { fetchJson, parseBody, parseJson, type Fetch, type JsonRequest } from './fetch-json.ts';

function answering(body: string, status = 200, headers: Record<string, string> = {}) {
  return vi.fn<Fetch>(() => Promise.resolve(new Response(body, { status, headers })));
}

function failing(error: Error) {
  return vi.fn<Fetch>(() => Promise.reject(error));
}

function request(fetch: Fetch, extra: Partial<JsonRequest> = {}): JsonRequest {
  return {
    fetch,
    service: 'Example',
    url: new URL('https://example.test/api/things/1?api_key=secret-key'),
    timeoutMs: 5000,
    ...extra,
  };
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}

describe('fetchJson', () => {
  it('sends a GET that asks for JSON, with a timeout', async () => {
    const fetch = answering('{}');

    await fetchJson(request(fetch));

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBeInstanceOf(URL);
    expect((url as URL).href).toBe('https://example.test/api/things/1?api_key=secret-key');
    expect(init?.method).toBe('GET');
    expect(new Headers(init?.headers).get('Accept')).toBe('application/json');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('sends a POST when asked', async () => {
    const fetch = answering('{}');

    await fetchJson(request(fetch, { method: 'POST' }));

    expect(fetch.mock.calls[0]?.[1]?.method).toBe('POST');
  });

  it('returns the parsed body, the text as received and the headers', async () => {
    const text = '{ "a": 1 }';

    const response = await fetchJson(request(answering(text, 200, { 'x-test': 'yes' })));

    expect(response.body).toEqual({ a: 1 });
    expect(response.text).toBe(text);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-test')).toBe('yes');
  });

  it('returns a JSON null body as null', async () => {
    expect((await fetchJson(request(answering('null')))).body).toBeNull();
  });

  it.each([429, 500, 502, 503])('makes HTTP %i a retryable error', async (status) => {
    const error = await caught(
      fetchJson(request(answering('{}', status, { 'x-rate-limit-remaining-minute': '0' }))),
    );

    expect(error).toBeInstanceOf(RetryableError);
    expect(error).toMatchObject({
      retryable: true,
      status,
      message: `Example GET /api/things/1 answered HTTP ${status}`,
    });
    expect((error as RetryableError).headers?.get('x-rate-limit-remaining-minute')).toBe('0');
  });

  it('makes HTTP 404 a not-found error', async () => {
    const error = await caught(fetchJson(request(answering('{}', 404))));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ retryable: false, status: 404 });
  });

  it.each([400, 401, 403, 422])(
    'makes HTTP %i a request error that is not retried',
    async (status) => {
      const error = await caught(fetchJson(request(answering('{}', status))));

      expect(error).toBeInstanceOf(RequestFailedError);
      expect(error).toMatchObject({ retryable: false, status });
    },
  );

  it('makes a network failure retryable', async () => {
    const error = await caught(fetchJson(request(failing(new TypeError('fetch failed')))));

    expect(error).toBeInstanceOf(RetryableError);
    expect((error as Error).message).toBe('Example GET /api/things/1 failed: fetch failed');
  });

  it('makes a timeout retryable', async () => {
    const timeout = new DOMException('The operation timed out.', 'TimeoutError');

    const error = await caught(fetchJson(request(failing(timeout))));

    expect(error).toBeInstanceOf(RetryableError);
    expect((error as Error).message).toBe(
      'Example GET /api/things/1 did not answer within 5 seconds',
    );
  });

  it('fails on a body that is not JSON', async () => {
    const error = await caught(fetchJson(request(answering('<html>busy</html>'))));

    expect(error).toBeInstanceOf(UnexpectedResponseError);
    expect((error as Error).message).toBe(
      'Example GET /api/things/1 answered with a body that is not JSON',
    );
  });

  it('never puts the query, which can hold the API key, in a message', async () => {
    const errors = await Promise.all([
      caught(fetchJson(request(answering('{}', 500)))),
      caught(fetchJson(request(failing(new Error('boom'))))),
      caught(fetchJson(request(answering('nope')))),
    ]);

    for (const error of errors) expect((error as Error).message).not.toContain('secret-key');
  });
});

describe('parseBody', () => {
  const schema = z.object({ id: z.number(), name: z.string() });
  const response = (body: unknown) => ({ status: 200, headers: new Headers(), text: '', body });

  it('returns the parsed data', () => {
    expect(parseBody(schema, response({ id: 1, name: 'a' }), 'thing')).toEqual({
      id: 1,
      name: 'a',
    });
  });

  it('names the paths that do not match, and no values', () => {
    const parse = () => parseBody(schema, response({ id: 'secret', name: 2 }), 'thing 1');

    expect(parse).toThrow(UnexpectedResponseError);
    expect(parse).toThrow('thing 1 does not match the schema at id, name');
  });

  it('names the root when the body is the wrong type', () => {
    expect(() => parseBody(schema, response(null), 'thing')).toThrow(
      'thing does not match the schema at (root)',
    );
  });
});

describe('parseJson', () => {
  const schema = z.object({ id: z.number() });

  it('parses a body read earlier', () => {
    expect(parseJson(schema, { id: 1 }, 'thing')).toEqual({ id: 1 });
  });

  it('throws an unexpected response error with no status', () => {
    let error: unknown;
    try {
      parseJson(schema, { id: 'x' }, 'stored thing');
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(UnexpectedResponseError);
    expect(error).toMatchObject({
      message: 'stored thing does not match the schema at id',
      status: null,
    });
  });
});
