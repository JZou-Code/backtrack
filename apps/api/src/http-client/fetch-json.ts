import type { z } from 'zod';
import {
  NotFoundError,
  RemoteError,
  type RemoteErrorDetails,
  RequestFailedError,
  RetryableError,
  UnexpectedResponseError,
} from './errors.ts';

export type Fetch = typeof globalThis.fetch;

export interface JsonRequest {
  fetch: Fetch;
  // Names the service in error messages, such as OpenDota.
  service: string;
  url: URL;
  method?: 'GET' | 'POST';
  timeoutMs: number;
}

export interface JsonResponse {
  status: number;
  headers: Headers;
  // The body exactly as received, for storing as a blob.
  text: string;
  body: unknown;
}

function describe(request: JsonRequest): string {
  // The path only: the query can hold an API key.
  return `${request.service} ${request.method ?? 'GET'} ${request.url.pathname}`;
}

function statusError(request: JsonRequest, status: number, headers: Headers): RemoteError {
  const message = `${describe(request)} answered HTTP ${status}`;
  if (status === 429 || status >= 500) return new RetryableError(message, { status, headers });
  if (status === 404) return new NotFoundError(message, { status, headers });
  return new RequestFailedError(message, { status, headers });
}

function transportError(request: JsonRequest, error: unknown): RetryableError {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return new RetryableError(
      `${describe(request)} did not answer within ${request.timeoutMs / 1000} seconds`,
      { cause: error },
    );
  }
  const reason = error instanceof Error ? error.message : String(error);
  return new RetryableError(`${describe(request)} failed: ${reason}`, { cause: error });
}

export async function fetchJson(request: JsonRequest): Promise<JsonResponse> {
  let response: Response;
  let text: string;
  try {
    response = await request.fetch(request.url, {
      method: request.method ?? 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(request.timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw statusError(request, response.status, response.headers);
    }
    text = await response.text();
  } catch (error) {
    throw error instanceof RemoteError ? error : transportError(request, error);
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new UnexpectedResponseError(
      `${describe(request)} answered with a body that is not JSON`,
      {
        status: response.status,
        headers: response.headers,
      },
    );
  }
  return { status: response.status, headers: response.headers, text, body };
}

export function parseBody<S extends z.ZodType>(
  schema: S,
  response: JsonResponse,
  what: string,
): z.output<S> {
  return parseJson(schema, response.body, what, {
    status: response.status,
    headers: response.headers,
  });
}

// Parses a body read earlier, such as one kept as a blob.
export function parseJson<S extends z.ZodType>(
  schema: S,
  body: unknown,
  what: string,
  details: RemoteErrorDetails = {},
): z.output<S> {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  // Paths only: values can be large and are outside data.
  const paths = result.error.issues
    .slice(0, 5)
    .map((issue) => issue.path.map(String).join('.') || '(root)')
    .join(', ');
  throw new UnexpectedResponseError(`${what} does not match the schema at ${paths}`, details);
}
