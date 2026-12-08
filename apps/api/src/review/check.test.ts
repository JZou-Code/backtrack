import type { Evidence, Review } from '@backtrack/shared';
import { describe, expect, it } from 'vitest';
import { reviewFixture } from '../test-support/index.ts';
import {
  applyCheck,
  checkAnswer,
  checkReview,
  notesInForce,
  playerNotes,
  resolveEvidence,
  type ReviewContext,
} from './check.ts';
import { sampleReview } from './sample.ts';

const { metrics, changes } = reviewFixture('8855104859');
const context: ReviewContext = { metrics, notes: notesInForce(changes) };
const WK = 2;
const fights = metrics.teamfights.applies ? metrics.teamfights.value.fights : [];
const wk = metrics.players.find((p) => p.playerSlot === WK);
const firstItem = wk?.itemTimings.applies ? wk.itemTimings.value.items[0] : undefined;
const firstDeath = wk?.deaths.applies ? wk.deaths.value.times[0] : undefined;
const note = context.notes[0];

const label = 'chip';

describe('resolveEvidence', () => {
  it('resolves references to real things in the match', () => {
    const real: Evidence[] = [
      { kind: 'lead_range', series: 'net_worth', fromMinute: 17, toMinute: 19, label },
      { kind: 'teamfight', index: 0, start: fights[0]?.start ?? 0, label },
      { kind: 'objective', objective: 'first_blood', side: 'radiant', time: -22, label },
      { kind: 'death', playerSlot: WK, time: firstDeath ?? 0, label },
      {
        kind: 'item_purchase',
        playerSlot: WK,
        itemKey: firstItem?.key ?? '',
        time: firstItem?.time ?? 0,
        label,
      },
      { kind: 'lane_result', playerSlot: WK, label },
      { kind: 'position_row', position: 3, label },
      { kind: 'benchmark', playerSlot: WK, stat: 'gold_per_min', label },
      { kind: 'radar_axis', playerSlot: WK, axis: 'survival', label },
      { kind: 'patch_note', noteId: note?.id ?? 0, label },
    ];

    expect(real.map((evidence) => resolveEvidence(evidence, context))).toEqual(
      real.map(() => null),
    );
  });

  it.each<[string, Evidence, RegExp]>([
    [
      'a range past the end of the series',
      { kind: 'lead_range', series: 'net_worth', fromMinute: 40, toMinute: 90, label },
      /series ends at minute 44/,
    ],
    [
      'a range that ends before it starts',
      { kind: 'lead_range', series: 'xp', fromMinute: 20, toMinute: 10, label },
      /ends before it starts/,
    ],
    [
      'a fight that does not exist',
      { kind: 'teamfight', index: 99, start: 100, label },
      /no teamfight 99/,
    ],
    ['a fight with the wrong start', { kind: 'teamfight', index: 0, start: 1, label }, /starts at/],
    [
      'a tower that was not lost then',
      { kind: 'objective', objective: 'tower', side: 'radiant', time: 600, label },
      /no tower for radiant at 600/,
    ],
    [
      'first blood on the wrong side',
      { kind: 'objective', objective: 'first_blood', side: 'dire', time: -22, label },
      /no first_blood/,
    ],
    [
      'a death after the match',
      { kind: 'death', playerSlot: WK, time: 9000, label },
      /outside the match/,
    ],
    [
      'a death that did not happen',
      { kind: 'death', playerSlot: WK, time: 61, label },
      /no death at 61/,
    ],
    [
      'an item bought at another time',
      { kind: 'item_purchase', playerSlot: WK, itemKey: firstItem?.key ?? 'x', time: 30, label },
      /did not buy/,
    ],
    [
      'an item the player never bought',
      {
        kind: 'item_purchase',
        playerSlot: WK,
        itemKey: 'rapier',
        time: firstItem?.time ?? 0,
        label,
      },
      /did not buy rapier/,
    ],
    [
      'a player who is not there',
      { kind: 'lane_result', playerSlot: 7, label },
      /no player in slot 7/,
    ],
    [
      'a benchmark that does not exist',
      { kind: 'benchmark', playerSlot: WK, stat: 'stuns', label },
      /no benchmark stuns/,
    ],
    [
      'a radar player who is not there',
      { kind: 'radar_axis', playerSlot: 9, axis: 'farm', label },
      /no player in slot 9/,
    ],
    [
      'a note not in force',
      { kind: 'patch_note', noteId: 1, label },
      /not among the notes in force/,
    ],
  ])('does not resolve %s', (_name, evidence, reason) => {
    expect(resolveEvidence(evidence, context)).toMatch(reason);
  });
});

describe('checkReview and applyCheck', () => {
  const review = sampleReview({ metrics, changes, playerSlot: WK });

  it('finds nothing wrong with the sample review', () => {
    expect(checkReview(review, context)).toEqual({ unresolved: [], problems: [] });
  });

  it('lists each broken reference with where it is, and drops what holds one', () => {
    const broken: Review = {
      ...review,
      turningPoints: review.turningPoints.map((point, index) =>
        index === 1
          ? {
              ...point,
              evidence: [...point.evidence, { kind: 'teamfight', index: 99, start: 5, label }],
            }
          : point,
      ),
      findings: review.findings.map((finding, index) =>
        index === 0
          ? { ...finding, evidence: [{ kind: 'patch_note', noteId: 1, label }] }
          : finding,
      ),
    };

    const { review: kept, check } = applyCheck(broken, context);

    expect(check.unresolved.map((u) => [u.where, u.index, u.evidence.kind])).toEqual([
      ['turning_point', 1, 'teamfight'],
      ['finding', 0, 'patch_note'],
    ]);
    expect(check.dropped).toEqual({ turningPoints: 1, findings: 1 });
    expect(kept.turningPoints).toHaveLength(review.turningPoints.length - 1);
    expect(kept.findings).toHaveLength(review.findings.length - 1);
  });

  it('says when the build finding cites no patch note although notes are in force', () => {
    expect(playerNotes(context, WK).length).toBeGreaterThan(0);
    const withoutNote: Review = {
      ...review,
      findings: review.findings.map((finding) =>
        finding.topic === 'build'
          ? { ...finding, evidence: finding.evidence.filter((e) => e.kind !== 'patch_note') }
          : finding,
      ),
    };

    expect(checkReview(withoutNote, context).problems).toEqual([
      "the player's hero or items have notes in force, but no build finding cites one",
    ]);
  });

  it('says when the review is of another match, version or player, or times are outside', () => {
    const wrong: Review = {
      ...review,
      subject: { ...review.subject, matchId: 1, metricsVersion: 3, playerSlot: 7 },
      turningPoints: [{ ...review.turningPoints[0]!, time: { from: 5000, to: 4000 } }],
    };

    expect(checkReview(wrong, context).problems).toEqual([
      'the review is of match 1, not 8855104859',
      'the review read metrics version 3, the match has 5',
      'turning point 1: the time 5000 s is outside the match (0 to 2666 s)',
      'turning point 1 ends before it starts',
      'there is no player in slot 7',
    ]);
  });
});

describe('checkAnswer', () => {
  it('returns the evidence of an answer that does not resolve', () => {
    const unresolved = checkAnswer(
      {
        questionId: 'lane',
        question: 'How did my lane go?',
        answer: 'x',
        lookups: [{ tool: 'lane_result', label: 'lane' }],
        evidence: [
          { kind: 'lane_result', playerSlot: WK, label },
          { kind: 'death', playerSlot: WK, time: 61, label },
        ],
      },
      context,
    );

    expect(unresolved.map((u) => u.evidence.kind)).toEqual(['death']);
  });
});
