import type { Evidence, MatchState } from '@backtrack/shared';
import { describe, expect, it } from 'vitest';
import { createModelRunLimiter, InMemoryCounterStore } from '../cost-controls/index.ts';
import { InMemoryMatchRepository, matchBlobKey, toMatchRows } from '../matches/index.ts';
import { fixtureMatch, toolDataFixture } from '../test-support/index.ts';
import { matchContext } from './harness/context.ts';
import {
  finalAnswer,
  ScriptedModel,
  toolCalls,
  type ScriptedTurn,
} from './harness/scripted-model.ts';
import type { ModelRequest } from './harness/model.ts';
import { InMemoryModelAnswerRepository, InMemoryModelRunRepository } from './runs/index.ts';
import { RunBoard } from './run-board.ts';
import { sampleGenerator } from './sample.ts';
import { answerQuestion, getReview, type ReviewServiceDeps } from './service.ts';

const data = toolDataFixture();
const MATCH = data.metrics.matchId;
const NOW = new Date('2026-12-08T10:00:00Z');

// The ids the opening context shows for references of one kind.
function idsFor(kind: Evidence['kind']): string[] {
  const context = matchContext(data, 2);
  return context.evidence.filter((e) => e.kind === kind).map((e) => context.citations.id(e));
}

// The ids the last tool result showed.
function idsInLastResult(request: ModelRequest): string[] {
  const last = request.messages.at(-1);
  if (last?.role !== 'tool_results') return [];
  return (JSON.parse(last.results[0]?.content ?? '{}') as { cite: string[] }).cite.map((entry) =>
    entry.slice(0, entry.indexOf(':')),
  );
}

function reviewTurns(): ScriptedTurn[] {
  return [
    toolCalls(['patch_notes', { hero: 'Wraith King' }]),
    (request) => {
      const notes = idsInLastResult(request).slice(0, 1);
      return finalAnswer({
        turningPoints: [
          {
            from: 2100,
            to: 2280,
            title: 'Radiant swing',
            text: 'Radiant gained.',
            favoured: 'radiant',
            evidence: idsFor('lead_range').slice(0, 1),
          },
          {
            from: 2206,
            to: 2250,
            title: 'Fight',
            text: 'A fight.',
            favoured: 'radiant',
            evidence: idsFor('teamfight').slice(0, 1),
          },
        ],
        findings: [
          {
            verdict: 'cost_you',
            topic: 'lane',
            claim: 'Behind in lane',
            explanation: 'At 10:00.',
            evidence: idsFor('lane_result'),
          },
          {
            verdict: 'mixed',
            topic: 'build',
            claim: 'Wraith King changed in 7.41d',
            explanation: 'A note.',
            evidence: notes,
          },
          {
            verdict: 'cost_you',
            topic: 'deaths',
            claim: 'Early deaths',
            explanation: 'Four before 7:30.',
            evidence: idsFor('death').slice(0, 4),
          },
        ],
        unknowns: ['Whether a death was a trade.'],
        suggestedQuestions: ['When did I buy my items?'],
      });
    },
  ];
}

async function setup(
  turns: ScriptedTurn[],
  limits = { runsPerClient: 4, runsWindowSeconds: 3600, runsPerDay: 12, dailyBudgetCents: 90 },
) {
  const matches = new InMemoryMatchRepository();
  const rows = toMatchRows(fixtureMatch('match-parsed.json'), {
    rawBlobKey: matchBlobKey(MATCH),
    fetchedAt: NOW,
    patchNumber: '7.41d',
  });
  await matches.save(
    { ...rows.match, matchId: MATCH },
    rows.players.map((p) => ({ ...p, matchId: MATCH })),
  );
  const client = new ScriptedModel(turns, 'claude-opus-5-5');
  const runs = new InMemoryModelRunRepository(matches);
  const answers = new InMemoryModelAnswerRepository();
  const board = new RunBoard();
  const state = {
    job: {} as MatchState['job'],
    match: {
      players: data.metrics.players.map((p) => ({ playerSlot: p.playerSlot })),
    } as unknown as MatchState['match'],
    metrics: data.metrics,
  };
  const deps: ReviewServiceDeps = {
    state: () => Promise.resolve(state),
    patchNotes: () => Promise.resolve(data.changes),
    generator: sampleGenerator,
    model: {
      setup: { client, caps: { maxSteps: 6, maxTokens: 100_000, maxOutputTokens: 4000 } },
      loadData: () => Promise.resolve(data),
      runs,
      answers,
      limiter: createModelRunLimiter(new InMemoryCounterStore(), limits),
      board,
      now: () => NOW,
    },
  };
  return { deps, client, runs, answers, board };
}

// Asks for the review, waits for the run it started, and asks again as the page's poll does.
async function reviewAfterRun(deps: ReviewServiceDeps, board: RunBoard, clientId: string) {
  const started = await getReview(MATCH, 2, deps, clientId);
  await board.idle();
  return { started, done: await getReview(MATCH, 2, deps, clientId) };
}

describe('getReview with a model', () => {
  it('starts a run the page polls, records it, and serves the cached review the next time', async () => {
    const { deps, client, runs, board } = await setup(reviewTurns());

    const { started, done: first } = await reviewAfterRun(deps, board, 'ip:a');
    const second = await getReview(MATCH, 2, deps, 'ip:b');

    expect(started).toEqual({
      kind: 'ok',
      response: { status: 'running', startedAt: NOW.toISOString() },
    });
    expect(first).toMatchObject({
      kind: 'ok',
      response: {
        status: 'ready',
        author: { kind: 'model', model: 'claude-opus-5-5', generator: 'review-p4+claude-opus-5-5' },
        lookups: [{ tool: 'patch_notes', label: 'patch notes for Wraith King' }],
        cached: false,
        incomplete: false,
        check: { dropped: { turningPoints: 0, findings: 0 } },
      },
    });
    expect(second).toMatchObject({ response: { status: 'ready', cached: true } });
    expect(client.requests).toHaveLength(2);
    const [run] = await runs.listForMatch(MATCH);
    expect(run).toMatchObject({
      playerSlot: 2,
      kind: 'review',
      generator: 'review-p4+claude-opus-5-5',
      turns: 2,
      droppedIds: [],
      question: null,
      toolCalls: [{ name: 'patch_notes', input: { hero: 'Wraith King' }, ok: true }],
      inputTokens: 2000,
      outputTokens: 400,
      costUsd: 0.016,
      outcome: 'answered',
      dropped: [],
    });
    expect((await runs.listForMatch(MATCH)).length).toBe(1);
  });

  it('starts one run however many requests ask while it runs', async () => {
    const { deps, client, runs, board } = await setup(reviewTurns());

    const asked = await Promise.all([
      getReview(MATCH, 2, deps, 'ip:a'),
      getReview(MATCH, 2, deps, 'ip:a'),
      getReview(MATCH, 2, deps, 'ip:b'),
    ]);
    await board.idle();

    expect(asked.map((r) => r.kind === 'ok' && r.response.status)).toEqual([
      'running',
      'running',
      'running',
    ]);
    expect(client.requests).toHaveLength(2);
    expect(await runs.listForMatch(MATCH)).toHaveLength(1);
  });

  it('answers limited when the client has used its runs, without calling the model', async () => {
    const { deps, client, board } = await setup(reviewTurns(), {
      runsPerClient: 0,
      runsWindowSeconds: 3600,
      runsPerDay: 12,
      dailyBudgetCents: 90,
    });

    const { done: result } = await reviewAfterRun(deps, board, 'ip:a');

    expect(result).toMatchObject({
      response: {
        status: 'limited',
        message: expect.stringContaining('this address has started 0 model runs') as string,
        retryAt: '2026-12-08T11:00:00.000Z',
      },
    });
    expect(client.requests).toHaveLength(0);
  });

  it('answers limited when the day budget would be passed', async () => {
    const { deps, board } = await setup(reviewTurns(), {
      runsPerClient: 4,
      runsWindowSeconds: 3600,
      runsPerDay: 12,
      dailyBudgetCents: 20,
    });

    expect((await reviewAfterRun(deps, board, 'ip:a')).done).toMatchObject({
      response: { status: 'limited', message: "today's model budget is used up" },
    });
  });

  it('records a failed run, says it failed once, and starts a new run when asked again', async () => {
    const { deps, runs, board } = await setup([new Error('network down'), ...reviewTurns()]);

    const { done: result } = await reviewAfterRun(deps, board, 'ip:a');
    const again = await getReview(MATCH, 2, deps, 'ip:a');
    await board.idle();

    expect(result).toMatchObject({
      response: { status: 'failed', reason: 'the run failed: network down' },
    });
    expect(again).toMatchObject({ response: { status: 'running' } });
    expect((await runs.listForMatch(MATCH)).map((r) => r.outcome)).toEqual(['answered', 'failed']);
  });
});

describe('answerQuestion with a model', () => {
  it('answers a free question, records it, and caches it by the normalised text', async () => {
    const { deps, client, runs } = await setup([
      toolCalls(['item_purchases', { player: 2, major_only: true }]),
      (request) =>
        finalAnswer({
          answer: 'Armlet of Mordiggian at 19:07 came first.',
          evidence: idsInLastResult(request).slice(0, 1),
        }),
    ]);

    const first = await answerQuestion(
      MATCH,
      { playerSlot: 2, questionId: null, text: 'Why was my Armlet so late?' },
      deps,
      'ip:a',
    );
    const again = await answerQuestion(
      MATCH,
      { playerSlot: 2, questionId: null, text: 'why was my armlet so late' },
      deps,
      'ip:a',
    );

    expect(first).toMatchObject({
      reply: {
        status: 'answered',
        cached: false,
        author: { kind: 'model', generator: 'question-p4+claude-opus-5-5' },
        answer: { lookups: [{ tool: 'item_purchases', label: 'item purchases of Wraith King' }] },
      },
    });
    expect(again).toMatchObject({ reply: { status: 'answered', cached: true } });
    expect(client.requests).toHaveLength(2);
    expect((await runs.listForMatch(MATCH))[0]).toMatchObject({
      kind: 'question',
      question: 'Why was my Armlet so late?',
    });
  });

  it('records an answer that does not fit the contract as failed, never throwing after the run', async () => {
    const { deps, runs } = await setup([finalAnswer({ answer: 'x', evidence: [] })]);

    const result = await answerQuestion(
      MATCH,
      { playerSlot: 2, questionId: null, text: 'why '.repeat(60) },
      deps,
      'ip:a',
    );

    expect(result).toMatchObject({
      reply: {
        status: 'failed',
        reason: expect.stringContaining('the answer did not fit the contract: question') as string,
      },
    });
    expect((await runs.listForMatch(MATCH))[0]).toMatchObject({
      kind: 'question',
      outcome: 'failed',
    });
  });

  it('drops ids the run never showed, records them, and shows the answer on what is left', async () => {
    const { deps, runs } = await setup([
      finalAnswer({ answer: 'He died at 4:28.', evidence: ['e999'] }),
      finalAnswer({
        answer: 'He died at 4:28.',
        evidence: [...idsFor('death').slice(0, 1), 'e999'],
      }),
    ]);

    const result = await answerQuestion(
      MATCH,
      { playerSlot: 2, questionId: null, text: 'When did I die first?' },
      deps,
      'ip:a',
    );

    expect(result).toMatchObject({
      reply: {
        status: 'answered',
        answer: { evidence: [{ kind: 'death', playerSlot: 2, time: 268 }] },
      },
    });
    expect((await runs.listForMatch(MATCH))[0]).toMatchObject({
      dropped: [],
      droppedIds: [{ where: 'answer', index: 0, id: 'e999' }],
    });
  });
});
