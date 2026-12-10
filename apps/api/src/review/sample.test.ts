import { questionAnswerSchema, reviewSchema } from '@backtrack/shared';
import { describe, expect, it } from 'vitest';
import { reviewFixture } from '../test-support/index.ts';
import { checkReview, notesInForce } from './check.ts';
import {
  deathCluster,
  SAMPLE_GENERATOR_ID,
  SAMPLE_QUESTIONS,
  sampleAnswer,
  sampleReview,
  sampleTurningPoints,
} from './sample.ts';

const full = reviewFixture('8855104859');
const roaming = reviewFixture('9124853730');

describe('sampleReview', () => {
  it('passes the contract and the citation check for every player of both matches', () => {
    for (const { metrics, changes } of [full, roaming]) {
      const context = { metrics, notes: notesInForce(changes) };
      for (const playerSlot of [null, ...metrics.players.map((p) => p.playerSlot)]) {
        const review = sampleReview({ metrics, changes, playerSlot });
        expect(reviewSchema.safeParse(review).success).toBe(true);
        expect(checkReview(review, context)).toEqual({ unresolved: [], problems: [] });
      }
    }
  });

  it('gives turning points only when no player is chosen', () => {
    const review = sampleReview({ ...full, playerSlot: null });

    expect(review.subject).toEqual({
      matchId: 8855104859,
      playerSlot: null,
      metricsVersion: 7,
      generator: SAMPLE_GENERATOR_ID,
    });
    expect(review.findings).toEqual([]);
    expect(review.unknowns).toEqual([]);
    expect(review.suggestedQuestions).toEqual([]);
  });

  it('tells the largest swing, the biggest fights and the comeback, in time order', () => {
    const points = sampleTurningPoints(full.metrics);

    expect(points.map((p) => [p.time.from, p.title])).toEqual([
      [1140, "Dire's largest lead"],
      [1382, 'Teamfight at 23:02'],
      [2100, 'Radiant gained 9,868 in 3 minutes'],
      [2523, 'Teamfight at 42:03'],
    ]);
    expect(points[2]?.evidence[0]).toEqual({
      kind: 'lead_range',
      series: 'net_worth',
      fromMinute: 35,
      toMinute: 38,
      label: 'Lead 35:00 to 38:00',
    });
    expect(points[1]?.text).toContain('Radiant lost 2 heroes and Dire 3 heroes.');
  });

  it("covers Wraith King's lane, first item, build with a patch note, deaths and farm", () => {
    const review = sampleReview({ ...full, playerSlot: 2 });

    expect(review.findings.map((f) => [f.topic, f.verdict])).toEqual([
      ['lane', 'cost_you'],
      ['items', 'cost_you'],
      ['build', 'mixed'],
      ['deaths', 'cost_you'],
      ['farm', 'went_well'],
    ]);
    expect(review.findings[0]?.claim).toBe('Behind Shadow Fiend in the top lane at 10:00');
    expect(review.findings[1]?.explanation).toContain(
      'Centaur Warrunner, Dire position 3, finished Radiance at 16:50; yours came 2:17 later.',
    );
    expect(review.findings[2]?.evidence[0]?.kind).toBe('patch_note');
    expect(review.findings[3]?.claim).toBe('4 deaths between 4:28 and 7:29');
    expect(review.unknowns[1]).toBe(
      'Which 5 of the 17 kills of Wraith King were ones it came back from: the scoreboard does not count them and the data does not say which.',
    );
    expect(review.suggestedQuestions).toEqual(SAMPLE_QUESTIONS);
  });

  it('is the same for the same input', () => {
    expect(sampleReview({ ...full, playerSlot: 2 })).toEqual(
      sampleReview({ ...full, playerSlot: 2 }),
    );
  });
});

describe('deathCluster', () => {
  it('finds the most deaths within five minutes, three or more', () => {
    expect(deathCluster([100, 500, 520, 700, 790, 2000])).toEqual([500, 520, 700, 790]);
    expect(deathCluster([100, 500, 1000])).toEqual([]);
    expect(deathCluster([])).toEqual([]);
  });
});

describe('sampleAnswer', () => {
  const input = { ...full, playerSlot: 2 };

  it.each(SAMPLE_QUESTIONS.map((q) => [q.id]))('answers %s with lookups and evidence', (id) => {
    const reply = sampleAnswer(input, id, 'text');
    if (reply.status !== 'answered') throw new Error(reply.status);

    expect(questionAnswerSchema.safeParse(reply.answer).success).toBe(true);
    expect(reply.answer.lookups.length).toBeGreaterThan(0);
  });

  it('lists the lookups an answer used', () => {
    const reply = sampleAnswer(input, 'item_timings', 'When did I buy my items?');

    expect(reply.status === 'answered' && reply.answer.lookups).toEqual([
      { tool: 'item_purchases', label: 'item purchases of Wraith King' },
    ]);
  });

  it('says free questions come with the real model', () => {
    expect(sampleAnswer(input, null, 'Why did we lose mid?')).toEqual({
      status: 'unsupported',
      message:
        'Free questions come with the real model. For now, pick one of the suggested questions.',
    });
  });
});
