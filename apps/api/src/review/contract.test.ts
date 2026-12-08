import {
  evidenceSchema,
  questionRequestSchema,
  reviewSchema,
  type Review,
} from '@backtrack/shared';
import { describe, expect, it } from 'vitest';
import { reviewFixture } from '../test-support/index.ts';
import { sampleReview } from './sample.ts';

const review: Review = sampleReview({ ...reviewFixture('8855104859'), playerSlot: 2 });

function issues(value: unknown): string[] {
  const result = reviewSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('the review contract', () => {
  it('accepts the sample review', () => {
    expect(issues(review)).toEqual([]);
  });

  it('needs two to four turning points', () => {
    expect(issues({ ...review, turningPoints: review.turningPoints.slice(0, 1) })).toHaveLength(1);
    expect(
      issues({ ...review, turningPoints: [...review.turningPoints, ...review.turningPoints] }),
    ).toHaveLength(1);
  });

  it('needs three to five findings, one of them a build finding, for a player', () => {
    expect(issues({ ...review, findings: review.findings.slice(0, 2) })).toContain(
      'a review for a player has 3 to 5 findings, not 2',
    );
    expect(
      issues({ ...review, findings: review.findings.filter((f) => f.topic !== 'build') }),
    ).toEqual(['a review for a player has a build finding']);
  });

  it('has no findings, unknowns or questions without a player', () => {
    expect(issues({ ...review, subject: { ...review.subject, playerSlot: null } })).toEqual([
      'a review without a player has no findings',
      'a review without a player has no unknowns',
      'a review without a player has no suggestedQuestions',
    ]);
  });

  it('refuses evidence that is free text or of an unknown kind', () => {
    expect(evidenceSchema.safeParse({ kind: 'note', text: 'trust me' }).success).toBe(false);
    expect(evidenceSchema.safeParse({ kind: 'patch_note', noteId: 5, label: '' }).success).toBe(
      false,
    );
    expect(
      evidenceSchema.safeParse({
        kind: 'item_purchase',
        playerSlot: 2,
        itemKey: 'BKB!',
        time: 5,
        label: 'x',
      }).success,
    ).toBe(false);
  });

  it('refuses a finding without evidence or with an unknown verdict', () => {
    const [first] = review.findings;
    expect(
      issues({ ...review, findings: [{ ...first, evidence: [] }, ...review.findings.slice(1)] }),
    ).not.toEqual([]);
    expect(
      issues({
        ...review,
        findings: [{ ...first, verdict: 'great' }, ...review.findings.slice(1)],
      }),
    ).not.toEqual([]);
  });

  it('checks a question request', () => {
    expect(
      questionRequestSchema.safeParse({ playerSlot: 2, questionId: 'lane', text: 'x' }).success,
    ).toBe(true);
    expect(
      questionRequestSchema.safeParse({ playerSlot: 2, questionId: null, text: ' ' }).success,
    ).toBe(false);
  });
});
