import type {
  ApiError,
  MatchState,
  PatchChanges,
  PatchList,
  PatchPage,
  QuestionReply,
  QuestionRequest,
  ReviewResponse,
  SubmitMatchRequest,
} from '@backtrack/shared';

export type Fetch = typeof globalThis.fetch;

export interface CallOptions {
  fetch: Fetch;
  signal?: AbortSignal;
}

// The API answered with an error body of its own.
export class ApiRequestError extends Error {
  override name = 'ApiRequestError';
  readonly status: number;
  // From a 429 body: seconds until a new lookup may start.
  readonly retryAfterSeconds: number | null;
  // From a 409 body: when a retry may run.
  readonly retryAt: string | null;

  constructor(status: number, message: string, extra: Omit<ApiError, 'error'> = {}) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = extra.retryAfterSeconds ?? null;
    this.retryAt = extra.retryAt ?? null;
  }
}

export function isLimited(error: unknown): error is ApiRequestError {
  return error instanceof ApiRequestError && error.status === 429;
}

export function isConflict(error: unknown): error is ApiRequestError {
  return error instanceof ApiRequestError && error.status === 409;
}

// No answer from the API: the request failed, or something in between answered without an
// API error body, as the dev server's proxy does when the API is down.
export class ApiUnreachableError extends Error {
  override name = 'ApiUnreachableError';
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 404;
}

export function isBadRequest(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 400;
}

function isApiError(body: unknown): body is ApiError {
  return (
    typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
  );
}

async function readJson<T>(response: Response): Promise<T> {
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    if (isApiError(body)) {
      throw new ApiRequestError(response.status, body.error, {
        retryAfterSeconds: body.retryAfterSeconds,
        retryAt: body.retryAt,
      });
    }
    throw new ApiUnreachableError(`the API did not answer (HTTP ${response.status})`);
  }
  if (body === undefined)
    throw new ApiUnreachableError('the API answered with a body that is not JSON');
  return body as T;
}

async function send<T>(
  path: string,
  init: RequestInit,
  { fetch, signal }: CallOptions,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, signal });
  } catch (error) {
    if (signal?.aborted === true) throw error;
    throw new ApiUnreachableError(error instanceof Error ? error.message : String(error));
  }
  return readJson(response);
}

export function submitMatch(matchId: number, options: CallOptions): Promise<MatchState> {
  const body: SubmitMatchRequest = { matchId };
  return send(
    '/api/matches',
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    options,
  );
}

export function getMatch(matchId: number, options: CallOptions): Promise<MatchState> {
  return send(`/api/matches/${matchId}`, { headers: { Accept: 'application/json' } }, options);
}

export function retryMatch(matchId: number, options: CallOptions): Promise<MatchState> {
  return send(
    `/api/matches/${matchId}/retry`,
    { method: 'POST', headers: { Accept: 'application/json' } },
    options,
  );
}

export function getPatchChanges(matchId: number, options: CallOptions): Promise<PatchChanges> {
  return send(
    `/api/matches/${matchId}/patch-notes`,
    { headers: { Accept: 'application/json' } },
    options,
  );
}

// The review of the match, or of the player in the slot.
export function getReview(
  matchId: number,
  playerSlot: number | null,
  options: CallOptions,
): Promise<ReviewResponse> {
  const query = playerSlot === null ? '' : `?player=${playerSlot}`;
  return send(
    `/api/matches/${matchId}/review${query}`,
    { headers: { Accept: 'application/json' } },
    options,
  );
}

export function askQuestion(
  matchId: number,
  request: QuestionRequest,
  options: CallOptions,
): Promise<QuestionReply> {
  return send(
    `/api/matches/${matchId}/review/questions`,
    {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    },
    options,
  );
}

export function listPatches(options: CallOptions): Promise<PatchList> {
  return send('/api/patches', { headers: { Accept: 'application/json' } }, options);
}

export function getPatch(patchNumber: string, options: CallOptions): Promise<PatchPage> {
  return send(
    `/api/patches/${encodeURIComponent(patchNumber)}`,
    { headers: { Accept: 'application/json' } },
    options,
  );
}
