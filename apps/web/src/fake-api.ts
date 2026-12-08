import { vi } from 'vitest';
import type { Fetch } from './api/index.ts';

// For tests only. An answer is a body for 200, a status with a body, or an error to throw.
export type Answer = unknown;

export interface Routes {
  // GET /api/matches/:id, one answer per call; the last repeats.
  match?: Answer[];
  // POST /api/matches
  submit?: Answer[];
  // POST /api/matches/:id/retry
  retry?: Answer[];
  // GET /api/matches/:id/patch-notes
  patchNotes?: Answer;
  // GET /api/matches/:id/review, by the player query: 'match' without one, else the slot.
  review?: Record<string, Answer>;
  // The same, one answer per call; the last repeats. Wins over review.
  reviewSeq?: Record<string, Answer[]>;
  // POST /api/matches/:id/review/questions, one answer per call; the last repeats.
  question?: Answer[];
  // GET /api/patches
  patches?: Answer;
  // GET /api/patches/:patchNumber, by patch number.
  patch?: Record<string, Answer>;
}

export function answer(status: number, body: unknown): { status: number; body: unknown } {
  return { status, body };
}

function isStatus(value: unknown): value is { status: number; body: unknown } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    'body' in value &&
    typeof value.status === 'number'
  );
}

function respond(value: Answer): Promise<Response> {
  if (value instanceof Error) return Promise.reject(value);
  if (isStatus(value)) {
    const text = typeof value.body === 'string' ? value.body : JSON.stringify(value.body);
    return Promise.resolve(new Response(text, { status: value.status }));
  }
  return Promise.resolve(Response.json(value));
}

const MISSING = answer(404, { error: 'no such API route' });

// A fetch that answers the API routes the page uses.
export function fakeApi(routes: Routes) {
  const counts = new Map<string, number>();
  const next = (name: string, list: Answer[] | undefined): Answer => {
    if (list === undefined || list.length === 0) return MISSING;
    const index = counts.get(name) ?? 0;
    counts.set(name, index + 1);
    return list[Math.min(index, list.length - 1)];
  };
  return vi.fn<Fetch>((input, init) => {
    const path =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    const method = init?.method ?? 'GET';
    if (method === 'POST' && path === '/api/matches') return respond(next('submit', routes.submit));
    if (method === 'POST' && path.endsWith('/retry')) return respond(next('retry', routes.retry));
    if (path.endsWith('/patch-notes')) return respond(routes.patchNotes ?? MISSING);
    if (method === 'POST' && path.endsWith('/review/questions')) {
      return respond(next('question', routes.question));
    }
    const review = /^\/api\/matches\/\d+\/review(?:\?player=(\d+))?$/.exec(path);
    if (review !== null) {
      const slot = review[1] ?? 'match';
      const seq = routes.reviewSeq?.[slot];
      if (seq !== undefined) return respond(next(`review:${slot}`, seq));
      return respond(routes.review?.[slot] ?? MISSING);
    }
    if (path.startsWith('/api/matches/')) return respond(next('match', routes.match));
    if (path === '/api/patches') return respond(routes.patches ?? MISSING);
    if (path.startsWith('/api/patches/')) {
      const patchNumber = decodeURIComponent(path.slice('/api/patches/'.length));
      return respond(
        routes.patch?.[patchNumber] ?? answer(404, { error: `there is no patch ${patchNumber}` }),
      );
    }
    return respond(MISSING);
  });
}

// The calls a fake received, as "METHOD path".
export function callsOf(fetch: ReturnType<typeof fakeApi>): string[] {
  return fetch.mock.calls.map(([input, init]) => {
    const path =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    return `${init?.method ?? 'GET'} ${path}`;
  });
}
