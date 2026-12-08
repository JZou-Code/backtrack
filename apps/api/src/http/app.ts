import type {
  ApiError,
  Health,
  MatchState,
  PatchChanges,
  PatchList,
  PatchPage,
  QuestionRequest,
  SubmitMatchRequest,
} from '@backtrack/shared';
import { questionRequestSchema } from '@backtrack/shared';
import express, { type ErrorRequestHandler, type Express, type Response } from 'express';
import {
  parseMatchIdParam,
  parseSubmitBody,
  type Refused,
  type RetryResult,
  type SubmitResult,
} from '../match-api/index.ts';
import type { AnswerResult, ReviewResult } from '../review/index.ts';
import { clientIdOf } from './client-id.ts';

export interface MatchService {
  submit(request: SubmitMatchRequest, clientId: string): Promise<SubmitResult>;
  get(matchId: number): Promise<MatchState | null>;
  // null when the match has no job.
  retry(matchId: number, clientId: string): Promise<RetryResult | null>;
  // null when the match is not stored yet.
  patchNotes(matchId: number): Promise<PatchChanges | null>;
  // The review of the match, or of one player in it.
  // clientId: who asks, for the model run limits.
  review(matchId: number, playerSlot: number | null, clientId: string): Promise<ReviewResult>;
  answer(matchId: number, request: QuestionRequest, clientId: string): Promise<AnswerResult>;
}

// A player slot as the address carries it: 0 to 4 and 128 to 132 in a normal match.
const PLAYER_SLOT = /^\d{1,3}$/;

export interface PatchService {
  list(): Promise<PatchList>;
  // null when there is no such patch.
  get(patchNumber: string): Promise<PatchPage | null>;
}

// A patch number as Valve writes it, such as 7.41 or 7.41d.
const PATCH_NUMBER = /^\d{1,2}\.\d{1,3}[a-z]?$/;

export interface AppOptions {
  matches: MatchService;
  patches: PatchService;
  health: () => Health;
  log?: (line: string) => void;
}

function sendError(
  response: Response,
  status: number,
  error: string,
  extra: Omit<ApiError, 'error'> = {},
): void {
  const body: ApiError = { error, ...extra };
  response.status(status).json(body);
}

function minutesText(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes === 1
    ? 'a minute'
    : minutes < 120
      ? `${minutes} minutes`
      : `${Math.round(minutes / 60)} hours`;
}

function sendLimited(response: Response, limit: Refused): void {
  response.setHeader('Retry-After', String(limit.retryAfterSeconds));
  sendError(
    response,
    429,
    `this address has started ${limit.limit} new match lookups in the last ${minutesText(limit.windowSeconds)}, the most allowed. Matches already looked up can still be read.`,
    { retryAfterSeconds: limit.retryAfterSeconds },
  );
}

export function createApp({ matches, patches, health, log }: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1kb' }));

  app.get('/api/health', (_request, response) => {
    response.json(health());
  });

  app.post('/api/matches', async (request, response) => {
    const parsed = parseSubmitBody(request.body);
    if (!parsed.ok) {
      sendError(response, 400, parsed.error);
      return;
    }
    const result = await matches.submit(parsed.value, clientIdOf(request));
    if (result.kind === 'limited') {
      sendLimited(response, result.limit);
      return;
    }
    response.status(result.kind === 'created' ? 201 : 200).json(result.state);
  });

  app.post('/api/matches/:matchId/retry', async (request, response) => {
    const parsed = parseMatchIdParam(request.params.matchId);
    if (!parsed.ok) {
      sendError(response, 400, parsed.error);
      return;
    }
    const result = await matches.retry(parsed.value, clientIdOf(request));
    if (result === null) {
      sendError(response, 404, `match ${parsed.value} has not been submitted`);
      return;
    }
    if (result.kind === 'limited') {
      sendLimited(response, result.limit);
      return;
    }
    if (result.kind === 'not_retryable') {
      sendError(
        response,
        409,
        result.reason,
        result.retryAt === null ? {} : { retryAt: result.retryAt.toISOString() },
      );
      return;
    }
    response.json(result.state);
  });

  app.get('/api/matches/:matchId', async (request, response) => {
    const parsed = parseMatchIdParam(request.params.matchId);
    if (!parsed.ok) {
      sendError(response, 400, parsed.error);
      return;
    }
    const state = await matches.get(parsed.value);
    if (state === null) {
      sendError(response, 404, `match ${parsed.value} has not been submitted`);
      return;
    }
    response.json(state);
  });

  app.get('/api/matches/:matchId/patch-notes', async (request, response) => {
    const parsed = parseMatchIdParam(request.params.matchId);
    if (!parsed.ok) {
      sendError(response, 400, parsed.error);
      return;
    }
    const changes = await matches.patchNotes(parsed.value);
    if (changes === null) {
      sendError(response, 404, `match ${parsed.value} is not stored yet`);
      return;
    }
    response.json(changes);
  });

  app.get('/api/matches/:matchId/review', async (request, response) => {
    const parsed = parseMatchIdParam(request.params.matchId);
    if (!parsed.ok) {
      sendError(response, 400, parsed.error);
      return;
    }
    const player = request.query.player;
    if (player !== undefined && (typeof player !== 'string' || !PLAYER_SLOT.test(player))) {
      sendError(response, 400, 'player must be a player slot, such as 0 or 128');
      return;
    }
    const result = await matches.review(
      parsed.value,
      player === undefined ? null : Number(player),
      clientIdOf(request),
    );
    if (result.kind === 'not_found') {
      sendError(response, 404, `match ${parsed.value} is not stored yet`);
      return;
    }
    if (result.kind === 'bad_player') {
      sendError(response, 400, result.message);
      return;
    }
    response.json(result.response);
  });

  app.post('/api/matches/:matchId/review/questions', async (request, response) => {
    const parsed = parseMatchIdParam(request.params.matchId);
    if (!parsed.ok) {
      sendError(response, 400, parsed.error);
      return;
    }
    const body = questionRequestSchema.safeParse(request.body);
    if (!body.success) {
      sendError(
        response,
        400,
        'the body is {"playerSlot": number or null, "questionId": string or null, "text": "up to 200 characters"}',
      );
      return;
    }
    const result = await matches.answer(parsed.value, body.data, clientIdOf(request));
    if (result.kind === 'not_found') {
      sendError(response, 404, `match ${parsed.value} is not stored yet`);
      return;
    }
    if (result.kind === 'bad_player') {
      sendError(response, 400, result.message);
      return;
    }
    response.json(result.reply);
  });

  app.get('/api/patches', async (_request, response) => {
    response.json(await patches.list());
  });

  app.get('/api/patches/:patchNumber', async (request, response) => {
    const { patchNumber } = request.params;
    if (!PATCH_NUMBER.test(patchNumber)) {
      sendError(response, 400, 'a patch number looks like 7.41 or 7.41d');
      return;
    }
    const page = await patches.get(patchNumber);
    if (page === null) {
      sendError(response, 404, `there is no patch ${patchNumber}`);
      return;
    }
    response.json(page);
  });

  app.use('/api', (_request, response) => {
    sendError(response, 404, 'no such API route');
  });

  // express.json fails with a status of its own for a body that is not JSON or is too large.
  const onError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    const status =
      typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      sendError(response, status, 'the request body could not be read');
      return;
    }
    log?.(`request failed: ${error instanceof Error ? error.message : String(error)}`);
    sendError(response, 500, 'the API failed');
  };
  app.use(onError);

  return app;
}
