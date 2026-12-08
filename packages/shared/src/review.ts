import { z } from 'zod';

// The review of one match, as a generator returns it. The sample generator builds it from
// templates now; a model will return the same shape later, checked by the same schema and the
// same citation check, so changing the generator changes one module.

export const SIDES = ['radiant', 'dire'] as const;
export const RADAR_AXIS_NAMES = ['farm', 'damage', 'push', 'fight', 'survival', 'support'] as const;
export const VERDICTS = ['went_well', 'cost_you', 'mixed'] as const;
export const FINDING_TOPICS = [
  'lane',
  'items',
  'build',
  'deaths',
  'fights',
  'farm',
  'role',
  'vision',
] as const;
export const OBJECTIVES = [
  'first_blood',
  'tower',
  'roshan',
  'barracks',
  'aegis',
  'tormentor',
] as const;

const sideSchema = z.enum(SIDES);
const slot = z.int().min(0).max(255);
// Game time in seconds. Negative before the horn.
const gameTime = z.int().min(-600).max(36_000);
// The text on the evidence chip.
const chipLabel = z.string().trim().min(1).max(60);

// A reference to something on the page or in the stored data, never free text. The citation
// check (apps/api/src/review/check.ts) resolves each one against the match.
export const evidenceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('lead_range'),
    series: z.enum(['net_worth', 'xp']),
    // Minutes of the lead series, n meaning n:00.
    fromMinute: z.int().min(0),
    toMinute: z.int().min(0),
    label: chipLabel,
  }),
  z.object({
    kind: z.literal('teamfight'),
    // The fight's place in the match's teamfights, and its start as a check.
    index: z.int().min(0),
    start: gameTime,
    label: chipLabel,
  }),
  z.object({
    kind: z.literal('objective'),
    objective: z.enum(OBJECTIVES),
    // first_blood: the killer's side. tower, barracks: the side that lost it. roshan, tormentor:
    // the side that killed. aegis: the side of the player who picked it up.
    side: sideSchema,
    time: gameTime,
    label: chipLabel,
  }),
  z.object({ kind: z.literal('death'), playerSlot: slot, time: gameTime, label: chipLabel }),
  z.object({
    kind: z.literal('item_purchase'),
    playerSlot: slot,
    itemKey: z.string().regex(/^[a-z0-9_]+$/),
    time: gameTime,
    label: chipLabel,
  }),
  z.object({ kind: z.literal('lane_result'), playerSlot: slot, label: chipLabel }),
  z.object({ kind: z.literal('position_row'), position: z.int().min(1).max(5), label: chipLabel }),
  z.object({
    kind: z.literal('benchmark'),
    playerSlot: slot,
    stat: z.string().regex(/^[a-z_]+$/),
    label: chipLabel,
  }),
  z.object({
    kind: z.literal('radar_axis'),
    playerSlot: slot,
    axis: z.enum(RADAR_AXIS_NAMES),
    label: chipLabel,
  }),
  z.object({ kind: z.literal('patch_note'), noteId: z.int().positive(), label: chipLabel }),
  // A player's gold, experience and last hits over a range of minutes.
  z.object({
    kind: z.literal('player_series'),
    playerSlot: slot,
    fromMinute: z.int().min(0),
    toMinute: z.int().min(0),
    label: chipLabel,
  }),
  // One pick or ban of the draft, by OpenDota's order field.
  z.object({ kind: z.literal('draft'), order: z.int().min(0).max(40), label: chipLabel }),
  // A buyback, as its marker on the event strip.
  z.object({ kind: z.literal('buyback'), playerSlot: slot, time: gameTime, label: chipLabel }),
  // A pause, by the game time it began.
  z.object({ kind: z.literal('pause'), time: gameTime, label: chipLabel }),
  // The kinds below are cite-only: the page has nothing to point at, so their chips do not jump.
  // A rune picked up, by the rune type code OpenDota logs.
  z.object({
    kind: z.literal('rune'),
    playerSlot: slot,
    time: gameTime,
    code: z.int().min(0).max(30),
    label: chipLabel,
  }),
  // The damage a player took: in all, or from one kind of source.
  z.object({
    kind: z.literal('damage_taken'),
    playerSlot: slot,
    source: z.enum([
      'total',
      'enemyHeroes',
      'alliedHeroes',
      'self',
      'buildings',
      'laneCreeps',
      'neutrals',
      'bosses',
      'other',
    ]),
    label: chipLabel,
  }),
  // A player's orders: actions per minute and what the orders were.
  z.object({ kind: z.literal('actions'), playerSlot: slot, label: chipLabel }),
  z.object({
    kind: z.literal('ward'),
    playerSlot: slot,
    ward: z.enum(['observer', 'sentry']),
    time: gameTime,
    label: chipLabel,
  }),
  z.object({
    kind: z.literal('income'),
    playerSlot: slot,
    measure: z.enum(['gold', 'xp']),
    // OpenDota's reason code, as a string of digits.
    reason: z.string().regex(/^\d{1,3}$/),
    label: chipLabel,
  }),
  z.object({
    kind: z.literal('damage'),
    playerSlot: slot,
    // The unit name of the hero damaged, such as npc_dota_hero_lion, or all for the total.
    target: z.string().regex(/^[a-z0-9_]+$/),
    label: chipLabel,
  }),
  z.object({
    kind: z.literal('game_value'),
    entity: z.enum(['hero', 'item', 'ability']),
    key: z.string().regex(/^[a-z0-9_]+$/),
    // The patch of the constants snapshot the values came from.
    patch: z.string().regex(/^\d{1,2}\.\d{1,3}[a-z]?$/),
    label: chipLabel,
  }),
]);
export type Evidence = z.infer<typeof evidenceSchema>;
export type EvidenceKind = Evidence['kind'];

// Evidence the page has no place to jump to. Its chip shows what it cites and does not move.
export const CITE_ONLY_KINDS: readonly EvidenceKind[] = [
  'ward',
  'income',
  'damage',
  'game_value',
  'rune',
  'damage_taken',
  'actions',
];
const CITE_ONLY_OBJECTIVES: readonly string[] = ['barracks', 'aegis', 'tormentor'];

export function isCiteOnly(evidence: Evidence): boolean {
  return (
    CITE_ONLY_KINDS.includes(evidence.kind) ||
    (evidence.kind === 'objective' && CITE_ONLY_OBJECTIVES.includes(evidence.objective))
  );
}

const evidenceList = z.array(evidenceSchema).min(1).max(8);

export const turningPointSchema = z.object({
  // A moment, or a range when `to` is set. Game time in seconds.
  time: z.object({ from: gameTime, to: gameTime.nullable() }),
  title: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(420),
  // The side the moment favoured. null when neither.
  favoured: sideSchema.nullable(),
  evidence: evidenceList,
});
export type TurningPoint = z.infer<typeof turningPointSchema>;

export const findingSchema = z.object({
  verdict: z.enum(VERDICTS),
  // build: a comment on the player's hero and items that cites the patch notes in force.
  topic: z.enum(FINDING_TOPICS),
  claim: z.string().trim().min(1).max(120),
  explanation: z.string().trim().min(1).max(420),
  evidence: evidenceList,
});
export type Finding = z.infer<typeof findingSchema>;
export type Verdict = Finding['verdict'];

export const suggestedQuestionSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]+$/),
  text: z.string().trim().min(1).max(100),
});
export type SuggestedQuestion = z.infer<typeof suggestedQuestionSchema>;

export const reviewSubjectSchema = z.object({
  matchId: z.int().positive(),
  // null: the review of the match without a chosen player, turning points only.
  playerSlot: slot.nullable(),
  metricsVersion: z.int().positive(),
  // Which generator wrote it: "sample-v1" now, later a prompt version and a model.
  generator: z.string().trim().min(1).max(80),
});
export type ReviewSubject = z.infer<typeof reviewSubjectSchema>;

export const reviewSchema = z
  .object({
    subject: reviewSubjectSchema,
    turningPoints: z.array(turningPointSchema).min(2).max(4),
    // For the chosen player only.
    findings: z.array(findingSchema).max(5),
    // What the data cannot show for the chosen player, so the review says where it stops.
    unknowns: z.array(z.string().trim().min(1).max(220)).max(3),
    suggestedQuestions: z.array(suggestedQuestionSchema).max(4),
  })
  .superRefine((review, context) => {
    const player = review.subject.playerSlot !== null;
    const count = (path: string, length: number, min: number, max: number) => {
      if (length < min || length > max) {
        context.addIssue({
          code: 'custom',
          path: [path],
          message: player
            ? `a review for a player has ${min} to ${max} ${path}, not ${length}`
            : `a review without a player has no ${path}`,
        });
      }
    };
    count('findings', review.findings.length, player ? 3 : 0, player ? 5 : 0);
    count('unknowns', review.unknowns.length, player ? 1 : 0, player ? 3 : 0);
    count('suggestedQuestions', review.suggestedQuestions.length, 0, player ? 4 : 0);
    if (player && !review.findings.some((finding) => finding.topic === 'build')) {
      context.addIssue({
        code: 'custom',
        path: ['findings'],
        message: 'a review for a player has a build finding',
      });
    }
  });
export type Review = z.infer<typeof reviewSchema>;

// One lookup an answer used, shown under it: a tool call for the model later.
export const lookupSchema = z.object({
  tool: z.string().regex(/^[a-z_]+$/),
  label: z.string().trim().min(1).max(100),
});
export type Lookup = z.infer<typeof lookupSchema>;

export const questionAnswerSchema = z.object({
  questionId: z.string().nullable(),
  question: z.string().trim().min(1).max(200),
  answer: z.string().trim().min(1).max(800),
  lookups: z.array(lookupSchema).min(1).max(6),
  evidence: z.array(evidenceSchema).max(8),
});
export type QuestionAnswer = z.infer<typeof questionAnswerSchema>;

export const questionRequestSchema = z.object({
  playerSlot: slot.nullable(),
  // Set when a suggested question was chosen.
  questionId: z
    .string()
    .regex(/^[a-z0-9_]+$/)
    .nullable(),
  text: z.string().trim().min(1).max(200),
});
export type QuestionRequest = z.infer<typeof questionRequestSchema>;

// What a model returns for a review: the review without its subject, which the harness sets.
export const modelReviewSchema = z.object({
  turningPoints: z.array(turningPointSchema).min(2).max(4),
  findings: z.array(findingSchema).max(5),
  unknowns: z.array(z.string().trim().min(1).max(220)).max(3),
  suggestedQuestions: z.array(suggestedQuestionSchema).max(4),
});
export type ModelReview = z.infer<typeof modelReviewSchema>;

// What a model returns for a question. The lookups are the tool calls the harness ran.
export const modelAnswerSchema = z.object({
  answer: z.string().trim().min(1).max(800),
  evidence: z.array(evidenceSchema).max(8),
});
export type ModelAnswer = z.infer<typeof modelAnswerSchema>;

// What a model writes: the model-facing schemas. Evidence is cited by the run-scoped ids the
// harness showed it (e1, e2, ...), never as reference objects, and every field is required with no
// unions, so the schema stays small enough for structured output to compile. The harness maps the
// ids back and builds the contract's Review or QuestionAnswer from it.
const citationIds = z
  .array(
    z
      .string()
      .trim()
      .regex(/^e\d{1,4}$/),
  )
  .min(1)
  .max(8);

export const modelReviewOutputSchema = z.object({
  turningPoints: z
    .array(
      z.object({
        // Game time in seconds. to equals from for a moment.
        from: gameTime,
        to: gameTime,
        title: z.string().trim().min(1).max(80),
        text: z.string().trim().min(1).max(420),
        favoured: z.enum(['radiant', 'dire', 'neither']),
        evidence: citationIds,
      }),
    )
    .min(2)
    .max(4),
  findings: z
    .array(
      z.object({
        verdict: z.enum(VERDICTS),
        topic: z.enum(FINDING_TOPICS),
        claim: z.string().trim().min(1).max(120),
        explanation: z.string().trim().min(1).max(420),
        evidence: citationIds,
      }),
    )
    .max(5),
  unknowns: z.array(z.string().trim().min(1).max(220)).max(3),
  suggestedQuestions: z.array(z.string().trim().min(1).max(100)).max(4),
});
export type ModelReviewOutput = z.infer<typeof modelReviewOutputSchema>;

export const modelAnswerOutputSchema = z.object({
  // Room is left for the note the harness adds to an incomplete answer, within the contract's 800.
  answer: z.string().trim().min(1).max(740),
  evidence: z
    .array(
      z
        .string()
        .trim()
        .regex(/^e\d{1,4}$/),
    )
    .max(8),
});
export type ModelAnswerOutput = z.infer<typeof modelAnswerOutputSchema>;

// Who wrote a review or an answer.
export type ReviewAuthor =
  | { kind: 'sample' }
  // generator: the prompt version and the model, such as review-p3+claude-sonnet-5-5.
  | { kind: 'model'; model: string; generator: string };

export type QuestionReply =
  | { status: 'answered'; answer: QuestionAnswer; author: ReviewAuthor; cached: boolean }
  // A question the generator cannot answer, such as a free question before the model.
  | { status: 'unsupported'; message: string }
  | { status: 'limited'; message: string; retryAt: string }
  | { status: 'failed'; reason: string };

// Evidence the citation check could not match to this match's data.
export interface UnresolvedEvidence {
  where: 'turning_point' | 'finding' | 'answer';
  index: number;
  evidence: Evidence;
  reason: string;
}

export interface ReviewCheck {
  unresolved: UnresolvedEvidence[];
  // Rules on the whole review that failed, such as a build finding without a patch note.
  problems: string[];
  // Turning points and findings left out because some of their evidence did not resolve.
  dropped: { turningPoints: number; findings: number };
}

export type ReviewResponse =
  | {
      status: 'ready';
      review: Review;
      check: ReviewCheck;
      author: ReviewAuthor;
      // The tool calls the run made, as the page lists them. Empty for the sample.
      lookups: Lookup[];
      // Served from the cache without a model run.
      cached: boolean;
      // Set when a cap stopped the run before the model finished.
      incomplete: boolean;
    }
  // No review for this match, with why: not parsed, not a standard 5v5, no metrics yet.
  | { status: 'unavailable'; reason: string }
  // The model run limits are reached; the page says when it can be tried again.
  | { status: 'limited'; message: string; retryAt: string }
  // The model run failed: an API error, or an answer that broke the contract twice.
  | { status: 'failed'; reason: string }
  // A model run is writing the review; the page asks again shortly.
  | { status: 'running'; startedAt: string };
