import {
  modelAnswerOutputSchema,
  modelReviewOutputSchema,
  type ModelAnswerOutput,
} from '@backtrack/shared';
import { describe, expect, it } from 'vitest';
import { toolDataFixture } from '../../test-support/index.ts';
import { applyCheck, notesInForce } from '../check.ts';
import { evidenceKey, matchFacts } from '../tools/index.ts';
import { CitationRegistry } from './citations.ts';
import { matchContext } from './context.ts';
import {
  CAP_MESSAGE,
  NOTHING_TO_CITE,
  outputSchemaOf,
  REPEAT_MESSAGE,
  runHarness,
  WRAP_UP_MESSAGE,
  type HarnessCaps,
} from './loop.ts';
import { ModelError, type ModelRequest } from './model.ts';
import {
  finalAnswer,
  ScriptedModel,
  SCRIPT_USAGE,
  toolCalls,
  type ScriptedTurn,
} from './scripted-model.ts';
import { answerQuestionWithModel, lookupsOf, withoutIds, writeReview } from './write.ts';

const data = toolDataFixture();
const CAPS: HarnessCaps = { maxSteps: 6, maxTokens: 100_000, maxOutputTokens: 4000 };

// The ids the last tool result in the request showed, as the model reads them: "e7: Death 4:28".
function citedIn(request: ModelRequest): string[] {
  const last = [...request.messages].reverse().find((m) => m.role === 'tool_results');
  if (last?.role !== 'tool_results') return [];
  return last.results.flatMap((r) =>
    r.isError ? [] : (JSON.parse(r.content) as { cite: string[] }).cite.map(idOf),
  );
}

function idOf(entry: string): string {
  return entry.slice(0, entry.indexOf(':'));
}

// The ids the opening context showed for references of one kind.
function contextIds(kind: string, playerSlot: number | null = 2): string[] {
  const context = matchContext(data, playerSlot);
  return context.evidence.filter((e) => e.kind === kind).map((e) => context.citations.id(e));
}

function run(turns: ScriptedTurn[], caps = CAPS) {
  const client = new ScriptedModel(turns);
  const context = matchContext(data, 2);
  const result = runHarness<ModelAnswerOutput>({
    client,
    system: 'system',
    opening: context.text,
    openingEvidence: context.evidence,
    citations: context.citations,
    data,
    outputSchema: outputSchemaOf(modelAnswerOutputSchema),
    validate: modelAnswerOutputSchema,
    citedIds: (value) => value.evidence,
    caps,
  });
  return { client, result };
}

describe('CitationRegistry', () => {
  it('gives each reference a short id, the same id when it comes back, and maps ids back', () => {
    const citations = new CitationRegistry();
    const death = { kind: 'death' as const, playerSlot: 2, time: 268, label: 'Death 4:28' };
    const fight = { kind: 'teamfight' as const, index: 0, start: 661, label: 'Fight at 11:01' };

    expect(citations.cite(death)).toBe('e1: Death 4:28');
    expect(citations.cite(fight)).toBe('e2: Fight at 11:01');
    expect(citations.id({ ...death, label: 'Wraith King death 4:28' })).toBe('e1');
    expect(citations.resolve(['e2', 'e1', 'e2', 'e9'])).toEqual({
      evidence: [fight, death],
      unknown: ['e9'],
    });
  });
});

describe('runHarness', () => {
  it('runs the tools the model calls and stops on a valid answer citing what they returned', async () => {
    const { client, result } = run([
      toolCalls(['deaths', { player: 2 }]),
      (request) =>
        finalAnswer({
          answer: 'Wraith King died first at 4:28.',
          evidence: citedIn(request).slice(0, 1),
        }),
    ]);
    const done = await result;

    expect(done.outcome).toBe('answered');
    expect(done.value?.evidence[0]).toMatch(/^e\d+$/);
    expect(done.citations.resolve(done.value?.evidence ?? []).evidence[0]).toMatchObject({
      kind: 'death',
      time: 268,
    });
    expect(done.unknownIds).toEqual([]);
    expect(done.toolCalls).toEqual([
      {
        name: 'deaths',
        input: { player: 2 },
        ok: true,
        resultChars: expect.any(Number) as number,
        label: 'deaths of Wraith King',
      },
    ]);
    expect(done.steps).toBe(2);
    expect(done.turnUsage).toEqual([SCRIPT_USAGE, SCRIPT_USAGE]);
    expect(done.usage).toEqual({
      inputTokens: 2000,
      outputTokens: 400,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    const second = client.requests[1];
    expect(second?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool_results']);
    expect(second?.toolChoice).toBe('auto');
    expect(second?.tools.map((t) => t.name)).toHaveLength(15);
  });

  it('shows references as ids beside their labels, in the context and in tool results', async () => {
    const { client, result } = run([
      toolCalls(['deaths', { player: 2 }]),
      finalAnswer({ answer: 'x', evidence: [] }),
    ]);
    await result;
    const opening = client.requests[0]?.messages[0];
    const reply = client.requests[1]?.messages.at(-1);
    const content =
      reply?.role === 'tool_results'
        ? (JSON.parse(reply.results[0]?.content ?? '{}') as object)
        : {};

    expect(opening?.role === 'user' && opening.text).toMatch(/"e1: [^"]+"/);
    expect(opening?.role === 'user' && opening.text).not.toContain('"kind":');
    expect(content).toMatchObject({
      cite: expect.arrayContaining([expect.stringMatching(/^e\d+: /)]) as unknown,
    });
    expect(JSON.stringify(content)).not.toContain('"playerSlot"');
  });

  it('asks once for a repair when the answer cites an id the run never showed, then drops it', async () => {
    const { client, result } = run([
      finalAnswer({ answer: 'x', evidence: ['e1', 'e999'] }),
      finalAnswer({ answer: 'x', evidence: ['e1', 'e999'] }),
    ]);
    const done = await result;
    const repair = client.requests[1]?.messages.at(-1);

    expect(repair?.role === 'user' && repair.text).toContain(
      'evidence cites ids this conversation never showed: e999',
    );
    expect(done.outcome).toBe('answered');
    expect(done.unknownIds).toEqual(['e999']);
  });

  it('answers a repeated call with a pointer to the first result, then asks for the answer without tools', async () => {
    const compare = [
      'compare_players',
      { players: [2, 'Shadow Fiend'], stats: ['last_hits'] },
    ] as const;
    const { client, result } = run([
      toolCalls([...compare]),
      toolCalls([...compare]),
      finalAnswer({ answer: 'Shadow Fiend had more last hits.', evidence: [] }),
    ]);
    const done = await result;
    const first = client.requests[1]?.messages.at(-1);
    const wrapUp = client.requests[2];

    expect(
      first?.role === 'tool_results' && JSON.parse(first.results[0]?.content ?? '{}'),
    ).toMatchObject({ cite: [], citeNote: NOTHING_TO_CITE });
    expect(wrapUp?.messages.at(-2)).toMatchObject({
      role: 'tool_results',
      results: [{ content: REPEAT_MESSAGE }],
    });
    expect(wrapUp?.messages.at(-1)).toEqual({ role: 'user', text: WRAP_UP_MESSAGE });
    expect(wrapUp?.toolChoice).toBe('none');
    expect(done.outcome).toBe('answered');
    expect(done.toolCalls.map((c) => [c.name, c.resultChars > 0])).toEqual([
      ['compare_players', true],
      ['compare_players', false],
    ]);
  });

  it('sends a bad tool input back as an error, and the model retries', async () => {
    const { client, result } = run([
      toolCalls(['deaths', { player: 'pudge' }]),
      toolCalls(['deaths', { player: 'Wraith King' }]),
      finalAnswer({ answer: 'Twelve deaths on the scoreboard.', evidence: [] }),
    ]);
    const done = await result;
    const errorTurn = client.requests[1]?.messages.at(-1);

    expect(done.outcome).toBe('answered');
    expect(done.toolCalls.map((c) => c.ok)).toEqual([false, true]);
    expect(errorTurn?.role === 'tool_results' && errorTurn.results[0]).toMatchObject({
      isError: true,
      content: expect.stringContaining('no player "pudge"') as string,
    });
  });

  it('answers an unknown tool with the list of tools', async () => {
    const { client, result } = run([
      toolCalls(['get_everything', {}]),
      finalAnswer({ answer: 'x', evidence: [] }),
    ]);
    await result;
    const reply = client.requests[1]?.messages.at(-1);

    expect(reply?.role === 'tool_results' && reply.results[0]?.content).toContain(
      'The tools are: player_timeline',
    );
  });

  it('stops at the step cap and asks for an answer without tools, marked incomplete', async () => {
    const calls = Array.from({ length: 5 }, (_, i) =>
      toolCalls(['objectives', { from_minute: i }]),
    );
    const { client, result } = run([...calls, finalAnswer({ answer: 'Partial.', evidence: [] })]);
    const done = await result;
    const last = client.requests.at(-1);

    expect(done.outcome).toBe('incomplete');
    expect(done.reason).toBe('the step limit of 6 model turns was reached');
    expect(done.steps).toBe(6);
    expect(last?.toolChoice).toBe('none');
    expect(last?.messages.at(-1)).toEqual({ role: 'user', text: CAP_MESSAGE });
  });

  it('stops at the token cap the same way', async () => {
    const heavy = (from: number) => ({
      ...toolCalls(['objectives', { from_minute: from }]),
      usage: { ...SCRIPT_USAGE, inputTokens: 60_000 },
    });
    const { result } = run([heavy(0), heavy(1), finalAnswer({ answer: 'Partial.', evidence: [] })]);
    const done = await result;

    expect(done.outcome).toBe('incomplete');
    expect(done.reason).toBe('the token limit of 100000 was reached');
    expect(done.toolCalls).toHaveLength(2);
  });

  it('asks once for a repair when the answer breaks the format, then accepts it', async () => {
    const { client, result } = run([
      { kind: 'final', text: '{"answer": ""}', usage: SCRIPT_USAGE },
      finalAnswer({ answer: 'Fixed.', evidence: [] }),
    ]);
    const done = await result;

    expect(done.outcome).toBe('answered');
    expect(done.repaired).toBe(true);
    const repair = client.requests[1]?.messages.at(-1);
    expect(repair?.role === 'user' && repair.text).toContain('does not match the required format');
  });

  it('repairs a bad answer on the next turn without tools, even at the last tool turn, and calls it complete', async () => {
    const { client, result } = run([
      toolCalls(['objectives', { from_minute: 0 }]),
      toolCalls(['objectives', { from_minute: 1 }]),
      toolCalls(['objectives', { from_minute: 2 }]),
      toolCalls(['objectives', { from_minute: 3 }]),
      {
        kind: 'final',
        text: JSON.stringify({ answer: 'x'.repeat(900), evidence: [] }),
        usage: SCRIPT_USAGE,
      },
      finalAnswer({ answer: 'Short now.', evidence: [] }),
    ]);
    const done = await result;

    expect(done.outcome).toBe('answered');
    expect(done.repaired).toBe(true);
    expect(done.steps).toBe(6);
    expect(client.requests.at(-1)?.toolChoice).toBe('none');
  });

  it('fails cleanly when the repair breaks the format too', async () => {
    const { result } = run([
      { kind: 'final', text: 'not json', usage: SCRIPT_USAGE },
      { kind: 'final', text: '{}', usage: SCRIPT_USAGE },
    ]);
    const done = await result;

    expect(done.outcome).toBe('failed');
    expect(done.value).toBeNull();
    expect(done.reason).toContain('after one repair');
  });

  it('fails cleanly on a model error or a refusal, keeping what it spent', async () => {
    const error = await run([
      toolCalls(['objectives', {}]),
      new ModelError('the model API answered 529', 529),
    ]).result;
    const refusal = await run([
      { kind: 'stopped', reason: 'the model declined to answer', usage: SCRIPT_USAGE },
    ]).result;

    expect(error).toMatchObject({
      outcome: 'failed',
      reason: 'the model API answered 529',
      steps: 2,
    });
    expect(error.usage.inputTokens).toBe(1000);
    expect(refusal).toMatchObject({ outcome: 'failed', reason: 'the model declined to answer' });
  });

  it('allows the references of the context and of the tool results, and nothing else', async () => {
    const done = await run([
      toolCalls(['vision', { player: 0 }]),
      finalAnswer({ answer: 'x', evidence: [] }),
    ]).result;
    const context = matchContext(data, 2);

    for (const item of context.evidence) expect(done.allowed.has(evidenceKey(item))).toBe(true);
    expect(done.citations.size).toBeGreaterThan(context.evidence.length);
    expect([...done.allowed].some((key) => key.includes('"ward"'))).toBe(true);
    expect(
      done.allowed.has(
        evidenceKey({ kind: 'ward', playerSlot: 130, ward: 'sentry', time: 1, label: 'x' }),
      ),
    ).toBe(false);
  });
});

describe('writeReview with a scripted model', () => {
  const points = () => [
    {
      from: 1140,
      to: 1140,
      title: 'Dire led',
      text: 'Dire led at 19:00.',
      favoured: 'dire',
      evidence: contextIds('lead_range').slice(0, 1),
    },
    {
      from: 2206,
      to: 2250,
      title: 'Fight',
      text: 'A fight.',
      favoured: 'radiant',
      evidence: contextIds('teamfight').slice(0, 1),
    },
  ];
  const findings = (ids: string[]) => [
    {
      verdict: 'cost_you',
      topic: 'deaths',
      claim: 'Four deaths before 7:30',
      explanation: 'From the deaths tool.',
      evidence: ids.slice(0, 2),
    },
    {
      verdict: 'mixed',
      topic: 'build',
      claim: 'Armlet first',
      explanation: 'From the purchases.',
      evidence: ids.slice(0, 1),
    },
    {
      verdict: 'went_well',
      topic: 'farm',
      claim: 'A death that never happened',
      explanation: 'Cites an id the run never showed.',
      evidence: ['e999'],
    },
  ];

  it('maps the ids back to references, leaves out a part citing only unknown ids, and the check passes the rest', async () => {
    const answer = (request: ModelRequest) =>
      finalAnswer({
        turningPoints: points(),
        findings: findings(citedIn(request)),
        unknowns: ['Whether each death was a mistake.'],
        suggestedQuestions: ['How did my lane go?'],
      });
    let cited: string[] = [];
    const client = new ScriptedModel([
      toolCalls(['deaths', { player: 2 }]),
      (request) => {
        cited = citedIn(request);
        return answer(request);
      },
      // The repair turn for e999 gets the same answer again.
      () =>
        finalAnswer({
          turningPoints: points(),
          findings: findings(cited),
          unknowns: ['Whether each death was a mistake.'],
          suggestedQuestions: ['How did my lane go?'],
        }),
    ]);

    const written = await writeReview({ client, caps: CAPS }, data, 2);
    if (written.review === null) throw new Error(written.harness.reason ?? 'no review');
    const { review, check } = applyCheck(written.review, {
      metrics: data.metrics,
      notes: notesInForce(data.changes),
      facts: matchFacts(data),
      allowed: written.harness.allowed,
    });

    expect(written.generator).toBe('review-p4+scripted');
    expect(written.review.subject).toEqual({
      matchId: 8855104859,
      playerSlot: 2,
      metricsVersion: 5,
      generator: 'review-p4+scripted',
    });
    expect(written.harness.repaired).toBe(true);
    expect(written.droppedIds).toEqual([{ where: 'finding', index: 2, id: 'e999' }]);
    expect(written.review.turningPoints[0]?.time).toEqual({ from: 1140, to: null });
    expect(written.review.turningPoints[0]?.evidence[0]?.kind).toBe('lead_range');
    expect(written.review.findings[0]?.evidence[0]).toMatchObject({ kind: 'death', time: 268 });
    expect(written.review.suggestedQuestions).toEqual([{ id: 'q1', text: 'How did my lane go?' }]);
    expect(check.dropped).toEqual({ turningPoints: 0, findings: 0 });
    expect(review.findings.map((f) => f.topic)).toEqual(['deaths', 'build']);
  });

  it('asks for a repair when a review for a player has too few findings', async () => {
    const client = new ScriptedModel([
      finalAnswer({
        turningPoints: points(),
        findings: [],
        unknowns: ['x'],
        suggestedQuestions: [],
      }),
      finalAnswer({
        turningPoints: points(),
        findings: [],
        unknowns: ['x'],
        suggestedQuestions: [],
      }),
    ]);

    const written = await writeReview({ client, caps: CAPS }, data, 2);

    expect(written.review).toBeNull();
    expect(written.harness.reason).toContain('findings: needs 3 to 5 items, has 0');
  });
});

describe('answerQuestionWithModel', () => {
  it('lists the tool calls it made as lookups, and marks an incomplete answer', async () => {
    const calls = Array.from({ length: 5 }, (_, i) =>
      toolCalls(['item_purchases', { player: 2, to_minute: 10 + i }]),
    );
    const client = new ScriptedModel([
      ...calls,
      finalAnswer({ answer: 'Armlet came first.', evidence: [] }),
    ]);

    const written = await answerQuestionWithModel(
      { client, caps: CAPS },
      data,
      2,
      'When did I buy my items?',
      'item_timings',
    );

    expect(written.answer).toMatchObject({
      questionId: 'item_timings',
      answer: 'Armlet came first. (Incomplete: the lookup limit was reached.)',
      lookups: [{ tool: 'item_purchases', label: 'item purchases of Wraith King' }],
    });
    expect(client.requests[0]?.messages[0]).toMatchObject({
      role: 'user',
      text: expect.stringContaining('The question, as data:\n"When did I buy my items?"') as string,
    });
  });
});

describe('the text a model writes', () => {
  it('loses any citation ids written into it', () => {
    expect(withoutIds('Lane creeps 6,768 (e36), heroes 6,584 [e37, e38] and more (see e40).')).toBe(
      'Lane creeps 6,768, heroes 6,584 and more.',
    );
    expect(withoutIds('Patch e7.41 is not an id.')).toBe('Patch e7.41 is not an id.');
  });

  it('lists at most six lookups, the last counting the rest', () => {
    const calls = Array.from({ length: 9 }, (_, i) => ({
      name: 'teamfights',
      input: {},
      ok: true,
      resultChars: 1,
      label: `teamfights ${i}`,
    }));

    const lookups = lookupsOf(calls);
    expect(lookups).toHaveLength(6);
    expect(lookups.at(-1)).toEqual({ tool: 'more', label: 'and 4 more lookups' });
  });
});

describe('outputSchemaOf', () => {
  it('closes every object and leaves out the constraints structured output does not take', () => {
    const text = JSON.stringify(outputSchemaOf(modelAnswerOutputSchema));

    expect(text).not.toMatch(
      /"(minLength|maxLength|minimum|maximum|maxItems|pattern|oneOf|\$schema)"/,
    );
    expect(text).toContain('"additionalProperties":false');
    expect(text).toContain('"description":"At most 740 characters."');
    expect(text).toContain('"description":"At most 8 items."');
  });

  it('gives the model-facing schemas no unions and no optional fields, so the grammar stays small', () => {
    for (const schema of [modelReviewOutputSchema, modelAnswerOutputSchema]) {
      const text = JSON.stringify(outputSchemaOf(schema));
      expect(text).not.toMatch(/"anyOf"|"allOf"|"type":\[/);
      const objects = [...text.matchAll(/"properties":\{/g)].length;
      expect([...text.matchAll(/"required":\[/g)]).toHaveLength(objects);
      expect(text.length).toBeLessThan(2000);
    }
  });
});
