import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toolDataFixture } from '../../test-support/index.ts';
import { answerQuestionWithModel } from '../harness/index.ts';
import { echoModel, evalSetSchema, scoreAnswer } from './eval.ts';

const SET = evalSetSchema.parse(
  JSON.parse(readFileSync(new URL('../../../evals/questions.json', import.meta.url), 'utf8')),
);

describe('the eval set and its scoring', () => {
  it('reads the example set', () => {
    expect(SET.entries.map((e) => e.id)).toEqual([
      'wk-armlet-time',
      'wk-early-deaths',
      'fight-36-46',
      'bkb-patch',
    ]);
  });

  it('scores the facts, the evidence kinds and the tools of an answer', () => {
    const entry = SET.entries[0];
    if (entry === undefined) throw new Error('no entry');
    const good = scoreAnswer(
      entry,
      {
        questionId: null,
        question: entry.question,
        answer: 'You finished it at 19:07.',
        lookups: [],
        evidence: [
          { kind: 'item_purchase', playerSlot: 2, itemKey: 'armlet', time: 1147, label: 'x' },
        ],
      },
      [{ name: 'item_purchases', input: {}, ok: true, resultChars: 1, label: 'x' }],
      null,
    );
    const bad = scoreAnswer(entry, null, [], 'the run failed');

    expect(good).toEqual({
      id: entry.id,
      pass: true,
      factsMissing: [],
      evidenceKindsMissing: [],
      toolsMissing: [],
      failure: null,
    });
    expect(bad).toMatchObject({
      pass: false,
      factsMissing: ['19:07'],
      toolsMissing: ['item_purchases'],
      failure: 'the run failed',
    });
  });

  it('runs an entry end to end with the echo model on the fixture match', async () => {
    const entry = SET.entries[0];
    if (entry === undefined) throw new Error('no entry');
    const written = await answerQuestionWithModel(
      { client: echoModel(entry), caps: { maxSteps: 4, maxTokens: 50_000, maxOutputTokens: 2000 } },
      toolDataFixture(),
      entry.playerSlot,
      entry.question,
      null,
    );

    const score = scoreAnswer(
      entry,
      written.answer,
      written.harness.toolCalls,
      written.harness.reason,
    );
    // The echo stand-in calls the right tool and cites what it returned; whether its quoted
    // text holds the facts is not its job.
    expect(written.harness.outcome).toBe('answered');
    expect(score).toMatchObject({ toolsMissing: [], evidenceKindsMissing: [], failure: null });
  });
});
