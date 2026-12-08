import {
  questionAnswerSchema,
  reviewSchema,
  type MatchState,
  type PatchChanges,
  type QuestionAnswer,
  type QuestionReply,
  type QuestionRequest,
  type Review,
  type ReviewAuthor,
  type ReviewCheck,
  type ReviewResponse,
  type UnresolvedEvidence,
} from '@backtrack/shared';
import type { ModelRunLimiter } from '../cost-controls/index.ts';
import { applyCheck, checkAnswer, notesInForce, type ReviewContext } from './check.ts';
import {
  answerQuestionWithModel,
  costUsd,
  generatorId,
  lookupsOf,
  writeReview,
  type HarnessResult,
  type DroppedId,
  type ModelSetup,
} from './harness/index.ts';
import {
  normaliseQuestion,
  type AnswerKey,
  type ModelAnswerRepository,
  type ModelRunRepository,
  type RunOutcome,
} from './runs/index.ts';
import type { RunBoard } from './run-board.ts';
import type { ReviewGenerator, ReviewInput } from './sample.ts';
import { matchFacts, type ToolData } from './tools/index.ts';

// What a model run is expected to cost, reserved against the daily budget before it starts and
// replaced by the real cost after. Rough upper figures for the default model (docs/review.md).
export const REVIEW_ESTIMATE_CENTS = 30;
export const QUESTION_ESTIMATE_CENTS = 12;

export interface ModelServiceDeps {
  setup: ModelSetup;
  loadData(
    matchId: number,
    state: { metrics: NonNullable<MatchState['metrics']>; changes: PatchChanges },
  ): Promise<ToolData | null>;
  runs: ModelRunRepository;
  answers: ModelAnswerRepository;
  limiter: ModelRunLimiter;
  // The review runs in flight, so the page polls a started run.
  board: RunBoard;
  now: () => Date;
}

export interface ReviewServiceDeps {
  state(matchId: number): Promise<MatchState | null>;
  patchNotes(matchId: number): Promise<PatchChanges | null>;
  // The sample generator: used when no model is set up.
  generator: ReviewGenerator;
  // Set when a key is configured.
  model?: ModelServiceDeps | null;
}

export type ReviewResult =
  | { kind: 'ok'; response: ReviewResponse }
  // The match has no job, or is not stored yet.
  | { kind: 'not_found' }
  | { kind: 'bad_player'; message: string };

export type AnswerResult =
  | { kind: 'ok'; reply: QuestionReply }
  | { kind: 'not_found' }
  | { kind: 'bad_player'; message: string };

type Prepared =
  | { kind: 'ready'; input: ReviewInput; context: ReviewContext; state: MatchState }
  | { kind: 'unavailable'; reason: string }
  | Exclude<ReviewResult, { kind: 'ok' }>;

async function prepare(
  matchId: number,
  playerSlot: number | null,
  deps: ReviewServiceDeps,
): Promise<Prepared> {
  const state = await deps.state(matchId);
  if (state === null) return { kind: 'not_found' };
  if (state.match === null) {
    return { kind: 'unavailable', reason: 'the match has not been read from OpenDota yet' };
  }
  if (
    playerSlot !== null &&
    !state.match.players.some((player) => player.playerSlot === playerSlot)
  ) {
    return { kind: 'bad_player', message: `match ${matchId} has no player in slot ${playerSlot}` };
  }
  const { metrics } = state;
  if (metrics === null) {
    return { kind: 'unavailable', reason: 'the metrics of this match are not computed yet' };
  }
  if (!metrics.scope.applies) {
    return {
      kind: 'unavailable',
      reason: `the review needs a parsed standard 5v5 match, and this one is left out: ${metrics.scope.reason}`,
    };
  }
  const changes = await deps.patchNotes(matchId);
  if (changes === null) return { kind: 'not_found' };
  return {
    kind: 'ready',
    input: { metrics, changes, playerSlot },
    context: { metrics, notes: notesInForce(changes) },
    state,
  };
}

function cents(usd: number | null): number {
  return usd === null ? 0 : Math.ceil(usd * 100);
}

interface CachedReview {
  review: Review;
  check: ReviewCheck;
  lookups: ReviewResponse extends infer R ? (R extends { lookups: infer L } ? L : never) : never;
}

async function recordRun<T>(
  model: ModelServiceDeps,
  fields: {
    matchId: number;
    playerSlot: number | null;
    kind: 'review' | 'question';
    generator: string;
    question: string | null;
    harness: HarnessResult<T>;
    outcome: RunOutcome;
    reason: string | null;
    dropped: UnresolvedEvidence[];
    droppedIds: DroppedId[];
    answer: unknown;
    durationMs: number;
    costUsd: number | null;
  },
): Promise<number> {
  const { harness } = fields;
  return model.runs.record({
    matchId: fields.matchId,
    playerSlot: fields.playerSlot,
    kind: fields.kind,
    generator: fields.generator,
    question: fields.question,
    toolCalls: harness.toolCalls.map((call) => ({
      name: call.name,
      input: call.input,
      ok: call.ok,
      resultChars: call.resultChars,
    })),
    inputTokens: harness.usage.inputTokens,
    outputTokens: harness.usage.outputTokens,
    cacheReadTokens: harness.usage.cacheReadTokens,
    cacheWriteTokens: harness.usage.cacheWriteTokens,
    costUsd: fields.costUsd,
    outcome: fields.outcome,
    reason: fields.reason,
    dropped: fields.dropped,
    droppedIds: fields.droppedIds,
    turns: harness.steps,
    turnUsage: harness.turnUsage,
    answer: fields.answer,
    durationMs: fields.durationMs,
    createdAt: model.now(),
  });
}

async function modelReview(
  matchId: number,
  playerSlot: number | null,
  prepared: Extract<Prepared, { kind: 'ready' }>,
  model: ModelServiceDeps,
  clientId: string,
): Promise<ReviewResponse> {
  const { metrics } = prepared.input;
  const modelId = model.setup.client.model;
  const generator = generatorId('review', modelId);
  const author = { kind: 'model' as const, model: modelId, generator };
  const key: AnswerKey = {
    matchId,
    playerSlot,
    metricsVersion: metrics.metricsVersion,
    generator,
    questionKey: '',
  };
  const fromCache = async (): Promise<ReviewResponse | null> => {
    const cached = await model.answers.get(key);
    if (cached === null) return null;
    const stored = cached.answer as CachedReview;
    return { status: 'ready', ...stored, author, cached: true, incomplete: false };
  };
  // The run in flight, or the result of one nobody has collected yet: the request that collects
  // it gets the run's own answer, not the cached copy.
  const boardKey = JSON.stringify(key);
  const onBoard = (): ReviewResponse | null => {
    const polled = model.board.poll(boardKey);
    if (polled === null) return null;
    return polled.kind === 'running'
      ? { status: 'running', startedAt: polled.startedAt.toISOString() }
      : polled.response;
  };
  const early = onBoard();
  if (early !== null) return early;
  const cached = await fromCache();
  if (cached !== null) return cached;
  // Polled again after the await, and nothing awaits between that poll and the start, so a
  // request that raced this one has either started the run or not: one run starts per key.
  const late = onBoard();
  if (late !== null) return late;
  const startedAt = model.now();
  model.board.start(boardKey, startedAt, async () => {
    // A run that settled between the cache read and the start has filled the cache.
    const filled = await fromCache();
    if (filled !== null) return filled;
    return runReview(matchId, playerSlot, prepared, model, clientId, author, key);
  });
  return { status: 'running', startedAt: startedAt.toISOString() };
}

// One model review run: limits, the harness, the citation check, the run record and the cache.
async function runReview(
  matchId: number,
  playerSlot: number | null,
  prepared: Extract<Prepared, { kind: 'ready' }>,
  model: ModelServiceDeps,
  clientId: string,
  author: Extract<ReviewAuthor, { kind: 'model' }>,
  key: AnswerKey,
): Promise<ReviewResponse> {
  const { metrics, changes } = prepared.input;
  const modelId = model.setup.client.model;
  const { generator } = author;
  const now = model.now();
  const decision = await model.limiter.take(clientId, now, REVIEW_ESTIMATE_CENTS);
  if (!decision.allowed) {
    return {
      status: 'limited',
      message: decision.message,
      retryAt: decision.retryAt.toISOString(),
    };
  }
  const data = await model.loadData(matchId, { metrics, changes });
  if (data === null) {
    await model.limiter.settle(now, REVIEW_ESTIMATE_CENTS, 0);
    return { status: 'failed', reason: 'the stored match data could not be read' };
  }
  const started = Date.now();
  const written = await writeReview(model.setup, data, playerSlot);
  const durationMs = Date.now() - started;
  const cost = costUsd(modelId, written.harness.usage);
  await model.limiter.settle(model.now(), REVIEW_ESTIMATE_CENTS, cents(cost));
  if (written.review === null) {
    await recordRun(model, {
      matchId,
      playerSlot,
      kind: 'review',
      generator,
      question: null,
      harness: written.harness,
      outcome: 'failed',
      reason: written.harness.reason,
      dropped: [],
      droppedIds: [],
      answer: null,
      durationMs,
      costUsd: cost,
    });
    return { status: 'failed', reason: written.harness.reason ?? 'the model run failed' };
  }
  const { review, check } = applyCheck(written.review, {
    ...prepared.context,
    facts: matchFacts(data),
    allowed: written.harness.allowed,
  });
  const lookups = lookupsOf(written.harness.toolCalls);
  const outcome = written.harness.outcome === 'incomplete' ? 'incomplete' : 'answered';
  const runId = await recordRun(model, {
    matchId,
    playerSlot,
    kind: 'review',
    generator,
    question: null,
    harness: written.harness,
    outcome,
    reason: written.harness.reason,
    dropped: check.unresolved,
    droppedIds: written.droppedIds,
    answer: written.review,
    durationMs,
    costUsd: cost,
  });
  if (outcome === 'answered') {
    const payload: CachedReview = { review, check, lookups };
    await model.answers.put({
      key,
      kind: 'review',
      answer: payload,
      runId,
      createdAt: model.now(),
    });
  }
  return {
    status: 'ready',
    review,
    check,
    author,
    lookups,
    cached: false,
    incomplete: outcome === 'incomplete',
  };
}

// The review of a match, or of one player in it. With a model set up: from the cache, or a
// limited, recorded model run. Without one: the sample generator. Either way the schema checks
// its shape and the citation check drops what does not point at this match's data.
export async function getReview(
  matchId: number,
  playerSlot: number | null,
  deps: ReviewServiceDeps,
  clientId = 'local',
): Promise<ReviewResult> {
  const prepared = await prepare(matchId, playerSlot, deps);
  if (prepared.kind === 'unavailable') {
    return { kind: 'ok', response: { status: 'unavailable', reason: prepared.reason } };
  }
  if (prepared.kind !== 'ready') return prepared;
  if (deps.model !== undefined && deps.model !== null) {
    return {
      kind: 'ok',
      response: await modelReview(matchId, playerSlot, prepared, deps.model, clientId),
    };
  }
  const written = reviewSchema.parse(await deps.generator.review(prepared.input));
  const { review, check } = applyCheck(written, prepared.context);
  return {
    kind: 'ok',
    response: {
      status: 'ready',
      review,
      check,
      author: { kind: 'sample' },
      lookups: [],
      cached: false,
      incomplete: false,
    },
  };
}

async function modelAnswer(
  matchId: number,
  request: QuestionRequest,
  prepared: Extract<Prepared, { kind: 'ready' }>,
  model: ModelServiceDeps,
  clientId: string,
): Promise<QuestionReply> {
  const { metrics, changes } = prepared.input;
  const modelId = model.setup.client.model;
  const generator = generatorId('question', modelId);
  const author = { kind: 'model' as const, model: modelId, generator };
  const key: AnswerKey = {
    matchId,
    playerSlot: request.playerSlot,
    metricsVersion: metrics.metricsVersion,
    generator,
    questionKey: normaliseQuestion(request.text),
  };
  const cached = await model.answers.get(key);
  if (cached !== null) {
    return { status: 'answered', answer: cached.answer as QuestionAnswer, author, cached: true };
  }
  const now = model.now();
  const decision = await model.limiter.take(clientId, now, QUESTION_ESTIMATE_CENTS);
  if (!decision.allowed) {
    return {
      status: 'limited',
      message: decision.message,
      retryAt: decision.retryAt.toISOString(),
    };
  }
  const data = await model.loadData(matchId, { metrics, changes });
  if (data === null) {
    await model.limiter.settle(now, QUESTION_ESTIMATE_CENTS, 0);
    return { status: 'failed', reason: 'the stored match data could not be read' };
  }
  const started = Date.now();
  const written = await answerQuestionWithModel(
    model.setup,
    data,
    request.playerSlot,
    request.text,
    request.questionId,
  );
  const durationMs = Date.now() - started;
  const cost = costUsd(modelId, written.harness.usage);
  await model.limiter.settle(model.now(), QUESTION_ESTIMATE_CENTS, cents(cost));
  const base = {
    matchId,
    playerSlot: request.playerSlot,
    kind: 'question' as const,
    generator,
    question: request.text,
    harness: written.harness,
    durationMs,
    costUsd: cost,
    droppedIds: written.droppedIds,
  };
  if (written.answer === null) {
    await recordRun(model, {
      ...base,
      outcome: 'failed',
      reason: written.harness.reason,
      dropped: [],
      answer: null,
    });
    return { status: 'failed', reason: written.harness.reason ?? 'the model run failed' };
  }
  // Checked against the contract, never thrown: the run is paid for and must be recorded.
  const parsed = questionAnswerSchema.safeParse(written.answer);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
      .join('; ');
    const reason = `the answer did not fit the contract: ${issues}`;
    await recordRun(model, {
      ...base,
      outcome: 'failed',
      reason,
      dropped: [],
      answer: written.answer,
    });
    return { status: 'failed', reason };
  }
  const answer = parsed.data;
  const unresolved = checkAnswer(answer, {
    ...prepared.context,
    facts: matchFacts(data),
    allowed: written.harness.allowed,
  });
  const outcome = written.harness.outcome === 'incomplete' ? 'incomplete' : 'answered';
  const runId = await recordRun(model, {
    ...base,
    outcome,
    reason: written.harness.reason,
    dropped: unresolved,
    answer,
  });
  if (unresolved.length > 0) {
    return {
      status: 'failed',
      reason: `the answer cited ${unresolved.length === 1 ? 'a reference' : `${unresolved.length} references`} that did not match this match's data, so it is not shown`,
    };
  }
  if (outcome === 'answered') {
    await model.answers.put({ key, kind: 'question', answer, runId, createdAt: model.now() });
  }
  return { status: 'answered', answer, author, cached: false };
}

// An answer to one question about the match. Without a model only the suggested questions have
// answers; with one, any question does.
export async function answerQuestion(
  matchId: number,
  request: QuestionRequest,
  deps: ReviewServiceDeps,
  clientId = 'local',
): Promise<AnswerResult> {
  const prepared = await prepare(matchId, request.playerSlot, deps);
  if (prepared.kind === 'unavailable') {
    return {
      kind: 'ok',
      reply: { status: 'unsupported', message: `No answers: ${prepared.reason}.` },
    };
  }
  if (prepared.kind !== 'ready') return prepared;
  if (deps.model !== undefined && deps.model !== null) {
    return {
      kind: 'ok',
      reply: await modelAnswer(matchId, request, prepared, deps.model, clientId),
    };
  }
  const reply = await deps.generator.answer(prepared.input, request.questionId, request.text);
  if (reply.status !== 'answered') return { kind: 'ok', reply };
  const answer = questionAnswerSchema.parse(reply.answer);
  const unresolved = checkAnswer(answer, prepared.context);
  if (unresolved.length > 0) {
    return {
      kind: 'ok',
      reply: {
        status: 'unsupported',
        message: `The answer was left out: ${unresolved.map((u) => u.reason).join('; ')}.`,
      },
    };
  }
  return { kind: 'ok', reply: { ...reply, answer } };
}
