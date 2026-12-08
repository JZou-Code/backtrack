import type { MatchState, Review } from '@backtrack/shared';
import { describe, expect, it } from 'vitest';
import { reviewFixture } from '../test-support/index.ts';
import { sampleGenerator, type ReviewGenerator } from './sample.ts';
import { answerQuestion, getReview, type ReviewServiceDeps } from './service.ts';

const { metrics, changes } = reviewFixture('8855104859');
const players = metrics.players.map((p) => ({ playerSlot: p.playerSlot }));

function stateWith(overrides: Partial<MatchState> = {}): MatchState {
  return {
    job: {} as MatchState['job'],
    match: { players } as unknown as MatchState['match'],
    metrics,
    ...overrides,
  };
}

function deps(
  state: MatchState | null = stateWith(),
  generator: ReviewGenerator = sampleGenerator,
): ReviewServiceDeps {
  return {
    state: () => Promise.resolve(state),
    patchNotes: () => Promise.resolve(changes),
    generator,
  };
}

describe('getReview', () => {
  it('answers the checked review, marked as a sample', async () => {
    const result = await getReview(8855104859, 2, deps());

    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok' || result.response.status !== 'ready') throw new Error('no review');
    expect(result.response.author).toEqual({ kind: 'sample' });
    expect(result.response.check.dropped).toEqual({ turningPoints: 0, findings: 0 });
    expect(result.response.review.findings).toHaveLength(5);
  });

  it('drops what the generator cites wrongly and says so', async () => {
    const lying: ReviewGenerator = {
      ...sampleGenerator,
      id: 'model-test',
      review: async (input) => {
        const review: Review = await sampleGenerator.review(input);
        return {
          ...review,
          findings: review.findings.map((finding, index) =>
            index === 3
              ? {
                  ...finding,
                  evidence: [{ kind: 'death', playerSlot: 2, time: 61, label: 'Death 1:01' }],
                }
              : finding,
          ),
        };
      },
    };

    const result = await getReview(8855104859, 2, deps(stateWith(), lying));
    if (result.kind !== 'ok' || result.response.status !== 'ready') throw new Error('no review');

    expect(result.response.check.dropped).toEqual({ turningPoints: 0, findings: 1 });
    expect(result.response.check.unresolved[0]?.reason).toBe('slot 2 has no death at 61 s');
    expect(result.response.review.findings.map((f) => f.topic)).not.toContain('deaths');
  });

  it('refuses a generator answer that breaks the contract', async () => {
    const broken: ReviewGenerator = {
      ...sampleGenerator,
      review: async (input) => ({ ...(await sampleGenerator.review(input)), turningPoints: [] }),
    };

    await expect(getReview(8855104859, null, deps(stateWith(), broken))).rejects.toThrow();
  });

  it('says what is missing for a match left out of the metrics', async () => {
    const left = stateWith({
      metrics: { ...metrics, scope: { applies: false, reason: 'match not parsed' } },
    });

    expect(await getReview(8855104859, null, deps(left))).toEqual({
      kind: 'ok',
      response: {
        status: 'unavailable',
        reason:
          'the review needs a parsed standard 5v5 match, and this one is left out: match not parsed',
      },
    });
    expect(await getReview(8855104859, null, deps(stateWith({ metrics: null })))).toMatchObject({
      response: { status: 'unavailable' },
    });
  });

  it('answers not found and bad player', async () => {
    expect(await getReview(1, null, deps(null))).toEqual({ kind: 'not_found' });
    expect(await getReview(8855104859, 7, deps())).toEqual({
      kind: 'bad_player',
      message: 'match 8855104859 has no player in slot 7',
    });
  });
});

describe('answerQuestion', () => {
  it('answers a suggested question and refuses a free one', async () => {
    const suggested = await answerQuestion(
      8855104859,
      { playerSlot: 2, questionId: 'lane', text: 'How did my lane go?' },
      deps(),
    );
    const free = await answerQuestion(
      8855104859,
      { playerSlot: 2, questionId: null, text: 'Why?' },
      deps(),
    );

    expect(suggested).toMatchObject({ kind: 'ok', reply: { status: 'answered' } });
    expect(free).toMatchObject({ kind: 'ok', reply: { status: 'unsupported' } });
  });
});
