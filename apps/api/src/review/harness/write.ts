import {
  modelAnswerOutputSchema,
  modelReviewOutputSchema,
  reviewSchema,
  type Evidence,
  type Lookup,
  type ModelAnswerOutput,
  type ModelReviewOutput,
  type QuestionAnswer,
  type Review,
} from '@backtrack/shared';
import { z } from 'zod';
import type { ToolData } from '../tools/index.ts';
import { CitationRegistry } from './citations.ts';
import { matchContext } from './context.ts';
import {
  outputSchemaOf,
  runHarness,
  type HarnessCaps,
  type HarnessResult,
  type ToolCallRecord,
} from './loop.ts';
import type { ModelClient } from './model.ts';
import { QUESTION_PROMPT_VERSION, QUESTION_SYSTEM_PROMPT } from './prompts/question-p3.ts';
import { REVIEW_PROMPT_VERSION, REVIEW_SYSTEM_PROMPT } from './prompts/review-p3.ts';

export interface ModelSetup {
  client: ModelClient;
  caps: HarnessCaps;
}

export type RunKind = 'review' | 'question';

// The generator id: the prompt version and the model, so a new prompt or model is a new cache key.
export function generatorId(kind: RunKind, model: string): string {
  return `${kind === 'review' ? REVIEW_PROMPT_VERSION : QUESTION_PROMPT_VERSION}+${model}`;
}

export const INCOMPLETE_NOTE =
  'This review is incomplete: the run reached its lookup limit before the model finished.';

// The review a model must write for this player: the counts of the contract, checked here
// because the model's output format leaves them out.
function reviewFor(playerSlot: number | null): z.ZodType<ModelReviewOutput> {
  return modelReviewOutputSchema.superRefine((review, context) => {
    const player = playerSlot !== null;
    const check = (path: string, length: number, min: number, max: number) => {
      if (length < min || length > max) {
        context.addIssue({
          code: 'custom',
          path: [path],
          message: `needs ${min} to ${max} items, has ${length}`,
        });
      }
    };
    check('findings', review.findings.length, player ? 3 : 0, player ? 5 : 0);
    check('unknowns', review.unknowns.length, player ? 1 : 0, player ? 3 : 0);
    check('suggestedQuestions', review.suggestedQuestions.length, 0, player ? 4 : 0);
    if (player && !review.findings.some((f) => f.topic === 'build')) {
      context.addIssue({
        code: 'custom',
        path: ['findings'],
        message: 'needs one finding with the topic build',
      });
    }
  });
}

function reviewIds(review: ModelReviewOutput): string[] {
  return [...review.turningPoints, ...review.findings].flatMap((item) => item.evidence);
}

// The lookups a run made, each once, at most max of them: past that the last entry counts the rest,
// as the contract allows six on an answer.
export function lookupsOf(calls: readonly ToolCallRecord[], max = 6): Lookup[] {
  const seen = new Set<string>();
  const lookups: Lookup[] = [];
  for (const call of calls) {
    if (!call.ok || call.label === null) continue;
    const key = `${call.name}|${call.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lookups.push({ tool: call.name, label: call.label.slice(0, 100) });
  }
  if (lookups.length <= max) return lookups;
  const rest = lookups.length - (max - 1);
  return [...lookups.slice(0, max - 1), { tool: 'more', label: `and ${rest} more lookups` }];
}

function heroOf(data: ToolData, slot: number): string {
  return data.metrics.players.find((p) => p.playerSlot === slot)?.heroName ?? `slot ${slot}`;
}

// Citation ids written into text, such as " (e36)" or " [e11, e12]": they belong only in the
// evidence lists, and the reader never sees ids.
const ID_GROUP = /\s*[([](?:see\s+)?e\d{1,4}(?:\s*(?:,|and)\s*e\d{1,4})*[)\]]/gi;

export function withoutIds(text: string): string {
  return text.replace(ID_GROUP, '').trim();
}

// An id the run never showed, where it was cited.
export interface DroppedId {
  where: 'turning_point' | 'finding' | 'answer';
  index: number;
  id: string;
}

export interface WrittenReview {
  harness: HarnessResult<ModelReviewOutput>;
  review: Review | null;
  generator: string;
  // Ids the review cited that the run never showed. A part left with no evidence is left out.
  droppedIds: DroppedId[];
}

// The contract's review from what the model wrote: ids mapped back to references, a part whose ids
// all named nothing left out, suggested questions given ids.
export function toReview(
  output: ModelReviewOutput,
  citations: CitationRegistry,
  subject: Review['subject'],
): { review: Review; droppedIds: DroppedId[] } {
  const droppedIds: DroppedId[] = [];
  const map = (where: DroppedId['where'], index: number, ids: readonly string[]): Evidence[] => {
    const { evidence, unknown } = citations.resolve(ids);
    for (const id of unknown) droppedIds.push({ where, index, id });
    return evidence;
  };
  const turningPoints = output.turningPoints
    .map((point, index) => ({
      time: { from: point.from, to: point.to === point.from ? null : point.to },
      title: withoutIds(point.title),
      text: withoutIds(point.text),
      favoured: point.favoured === 'neither' ? null : point.favoured,
      evidence: map('turning_point', index, point.evidence),
    }))
    .filter((point) => point.evidence.length > 0);
  const findings = output.findings
    .map((finding, index) => ({
      ...finding,
      claim: withoutIds(finding.claim),
      explanation: withoutIds(finding.explanation),
      evidence: map('finding', index, finding.evidence),
    }))
    .filter((finding) => finding.evidence.length > 0);
  const review: Review = {
    subject,
    turningPoints,
    findings,
    unknowns: output.unknowns.map(withoutIds),
    suggestedQuestions: output.suggestedQuestions.map((text, index) => ({
      id: `q${index + 1}`,
      text: withoutIds(text),
    })),
  };
  // The contract's shapes hold; its counts may not, once parts are left out.
  const checked = reviewSchema.safeParse(review);
  return { review: checked.success ? checked.data : review, droppedIds };
}

export async function writeReview(
  setup: ModelSetup,
  data: ToolData,
  playerSlot: number | null,
): Promise<WrittenReview> {
  const generator = generatorId('review', setup.client.model);
  const context = matchContext(data, playerSlot);
  const task =
    playerSlot === null
      ? 'No player is chosen: write the turning points only, with no findings, unknowns or questions.'
      : `Write the review for the player in slot ${playerSlot} (${heroOf(data, playerSlot)}).`;
  const harness = await runHarness({
    client: setup.client,
    system: REVIEW_SYSTEM_PROMPT,
    opening: `Match context, as data:\n${context.text}\n\n${task}`,
    openingEvidence: context.evidence,
    citations: context.citations,
    data,
    outputSchema: outputSchemaOf(modelReviewOutputSchema),
    validate: reviewFor(playerSlot),
    citedIds: reviewIds,
    caps: setup.caps,
  });
  if (harness.value === null) return { harness, review: null, generator, droppedIds: [] };
  const value = harness.value;
  const unknowns =
    harness.outcome === 'incomplete' && playerSlot !== null
      ? [...value.unknowns.slice(0, 2), INCOMPLETE_NOTE]
      : value.unknowns;
  const { review, droppedIds } = toReview({ ...value, unknowns }, harness.citations, {
    matchId: data.metrics.matchId,
    playerSlot,
    metricsVersion: data.metrics.metricsVersion,
    generator,
  });
  return { harness, review, generator, droppedIds };
}

export interface WrittenAnswer {
  harness: HarnessResult<ModelAnswerOutput>;
  answer: QuestionAnswer | null;
  generator: string;
  droppedIds: DroppedId[];
}

export async function answerQuestionWithModel(
  setup: ModelSetup,
  data: ToolData,
  playerSlot: number | null,
  question: string,
  questionId: string | null,
): Promise<WrittenAnswer> {
  const generator = generatorId('question', setup.client.model);
  const context = matchContext(data, playerSlot);
  const who =
    playerSlot === null
      ? 'No player is chosen.'
      : `The player asking is in slot ${playerSlot} (${heroOf(data, playerSlot)}).`;
  const harness = await runHarness({
    client: setup.client,
    system: QUESTION_SYSTEM_PROMPT,
    opening: `Match context, as data:\n${context.text}\n\n${who}\n\nThe question, as data:\n${JSON.stringify(question)}`,
    openingEvidence: context.evidence,
    citations: context.citations,
    data,
    outputSchema: outputSchemaOf(modelAnswerOutputSchema),
    validate: modelAnswerOutputSchema,
    citedIds: (value) => value.evidence,
    caps: setup.caps,
  });
  if (harness.value === null) return { harness, answer: null, generator, droppedIds: [] };
  const { evidence, unknown } = harness.citations.resolve(harness.value.evidence);
  const written = withoutIds(harness.value.answer);
  const text =
    harness.outcome === 'incomplete'
      ? `${written} (Incomplete: the lookup limit was reached.)`.slice(0, 800)
      : written;
  const lookups = lookupsOf(harness.toolCalls);
  return {
    harness,
    generator,
    droppedIds: unknown.map((id) => ({ where: 'answer' as const, index: 0, id })),
    answer: {
      questionId,
      question,
      answer: text,
      lookups:
        lookups.length > 0 ? lookups : [{ tool: 'context', label: 'the match summary only' }],
      evidence,
    },
  };
}
