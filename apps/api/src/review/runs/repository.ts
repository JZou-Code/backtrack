import type { UnresolvedEvidence } from '@backtrack/shared';
import type { Knex } from 'knex';
import { z } from 'zod';
import type { MatchRepository } from '../../matches/index.ts';
import type { Usage } from '../harness/model.ts';

export type RunKind = 'review' | 'question';
export type RunOutcome = 'answered' | 'incomplete' | 'failed';

export interface RecordedToolCall {
  name: string;
  input: unknown;
  ok: boolean;
  resultChars: number;
}

// One row of model_runs: everything about a run except the model's text, which is kept only as
// the final structured answer.
export interface ModelRunRecord {
  matchId: number;
  playerSlot: number | null;
  kind: RunKind;
  generator: string;
  question: string | null;
  toolCalls: RecordedToolCall[];
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number | null;
  outcome: RunOutcome;
  reason: string | null;
  dropped: UnresolvedEvidence[];
  // Citation ids the answer named that the run never showed.
  droppedIds: { where: string; index: number; id: string }[];
  // Model turns, and the usage of each in order.
  turns: number;
  turnUsage: Usage[];
  answer: unknown;
  durationMs: number;
  createdAt: Date;
}

export interface StoredModelRun extends ModelRunRecord {
  id: number;
}

export interface AnswerKey {
  matchId: number;
  playerSlot: number | null;
  metricsVersion: number;
  generator: string;
  // The normalised question; empty for a review.
  questionKey: string;
}

export interface CachedAnswer {
  key: AnswerKey;
  kind: RunKind;
  answer: unknown;
  runId: number | null;
  createdAt: Date;
}

export class UnknownMatchError extends Error {
  override name = 'UnknownMatchError';
}

export interface ModelRunRepository {
  // Returns the new run's id.
  record(run: ModelRunRecord): Promise<number>;
  // Newest first.
  listForMatch(matchId: number): Promise<StoredModelRun[]>;
}

export interface ModelAnswerRepository {
  get(key: AnswerKey): Promise<CachedAnswer | null>;
  // Replaces an answer with the same key.
  put(answer: CachedAnswer): Promise<void>;
}

// Lower case, spaces collapsed, end punctuation dropped: "How did my lane go?" and "how did my
// lane go" are the same question.
export function normaliseQuestion(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[?.!\s]+$/, '');
}

function keyString(key: AnswerKey): string {
  return [
    key.matchId,
    key.playerSlot ?? -1,
    key.metricsVersion,
    key.generator,
    key.questionKey,
  ].join('|');
}

export class InMemoryModelRunRepository implements ModelRunRepository {
  readonly #runs: StoredModelRun[] = [];
  readonly #matches: MatchRepository;

  constructor(matches: MatchRepository) {
    this.#matches = matches;
  }

  async record(run: ModelRunRecord): Promise<number> {
    if ((await this.#matches.get(run.matchId)) === null) {
      throw new UnknownMatchError(`no match ${run.matchId}`);
    }
    const id = this.#runs.length + 1;
    this.#runs.push(structuredClone({ ...run, id }));
    return id;
  }

  listForMatch(matchId: number): Promise<StoredModelRun[]> {
    return Promise.resolve(
      structuredClone(
        this.#runs
          .filter((run) => run.matchId === matchId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id),
      ),
    );
  }
}

export class InMemoryModelAnswerRepository implements ModelAnswerRepository {
  readonly #answers = new Map<string, CachedAnswer>();

  get(key: AnswerKey): Promise<CachedAnswer | null> {
    const found = this.#answers.get(keyString(key));
    return Promise.resolve(found === undefined ? null : structuredClone(found));
  }

  put(answer: CachedAnswer): Promise<void> {
    this.#answers.set(keyString(answer.key), structuredClone(answer));
    return Promise.resolve();
  }
}

const runRow = z.object({
  id: z.coerce.number(),
  match_id: z.coerce.number(),
  player_slot: z.number().nullable(),
  kind: z.enum(['review', 'question']),
  generator: z.string(),
  question: z.string().nullable(),
  tool_calls: z.array(
    z.looseObject({
      name: z.string(),
      input: z.unknown(),
      ok: z.boolean(),
      resultChars: z.number(),
    }),
  ),
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_read_tokens: z.number(),
  cache_write_tokens: z.number(),
  cost_usd: z.union([z.string(), z.number()]).nullable(),
  outcome: z.enum(['answered', 'incomplete', 'failed']),
  reason: z.string().nullable(),
  dropped: z.array(z.unknown()),
  dropped_ids: z.array(z.looseObject({ where: z.string(), index: z.number(), id: z.string() })),
  turns: z.number(),
  turn_usage: z.array(
    z.looseObject({
      inputTokens: z.number(),
      outputTokens: z.number(),
      cacheReadTokens: z.number(),
      cacheWriteTokens: z.number(),
    }),
  ),
  answer: z.unknown(),
  duration_ms: z.number(),
  created_at: z.date(),
});

function isForeignKeyViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23503';
}

export class KnexModelRunRepository implements ModelRunRepository {
  readonly #db: Knex;

  constructor(db: Knex) {
    this.#db = db;
  }

  async record(run: ModelRunRecord): Promise<number> {
    try {
      const rows: { id: string | number }[] = await this.#db('model_runs')
        .insert({
          match_id: run.matchId,
          player_slot: run.playerSlot,
          kind: run.kind,
          generator: run.generator,
          question: run.question,
          tool_calls: JSON.stringify(run.toolCalls),
          input_tokens: run.inputTokens,
          output_tokens: run.outputTokens,
          cache_read_tokens: run.cacheReadTokens,
          cache_write_tokens: run.cacheWriteTokens,
          cost_usd: run.costUsd,
          outcome: run.outcome,
          reason: run.reason,
          dropped: JSON.stringify(run.dropped),
          dropped_ids: JSON.stringify(run.droppedIds),
          turns: run.turns,
          turn_usage: JSON.stringify(run.turnUsage),
          answer:
            run.answer === null || run.answer === undefined ? null : JSON.stringify(run.answer),
          duration_ms: run.durationMs,
          created_at: run.createdAt,
        })
        .returning('id');
      return Number(rows[0]?.id);
    } catch (error) {
      if (isForeignKeyViolation(error))
        throw new UnknownMatchError(`no match ${run.matchId}`, { cause: error });
      throw error;
    }
  }

  async listForMatch(matchId: number): Promise<StoredModelRun[]> {
    const rows: unknown[] = await this.#db('model_runs')
      .where('match_id', matchId)
      .orderBy([
        { column: 'created_at', order: 'desc' },
        { column: 'id', order: 'desc' },
      ]);
    return rows.map((raw) => {
      const row = runRow.parse(raw);
      return {
        id: row.id,
        matchId: row.match_id,
        playerSlot: row.player_slot,
        kind: row.kind,
        generator: row.generator,
        question: row.question,
        toolCalls: row.tool_calls.map((c) => ({
          name: c.name,
          input: c.input,
          ok: c.ok,
          resultChars: c.resultChars,
        })),
        inputTokens: row.input_tokens,
        outputTokens: row.output_tokens,
        cacheReadTokens: row.cache_read_tokens,
        cacheWriteTokens: row.cache_write_tokens,
        costUsd: row.cost_usd === null ? null : Number(row.cost_usd),
        outcome: row.outcome,
        reason: row.reason,
        dropped: row.dropped as UnresolvedEvidence[],
        droppedIds: row.dropped_ids.map((d) => ({ where: d.where, index: d.index, id: d.id })),
        turns: row.turns,
        turnUsage: row.turn_usage.map((u) => ({
          inputTokens: u.inputTokens,
          outputTokens: u.outputTokens,
          cacheReadTokens: u.cacheReadTokens,
          cacheWriteTokens: u.cacheWriteTokens,
        })),
        answer: row.answer ?? null,
        durationMs: row.duration_ms,
        createdAt: row.created_at,
      };
    });
  }
}

const answerRow = z.object({
  match_id: z.coerce.number(),
  player_slot: z.number(),
  metrics_version: z.number(),
  generator: z.string(),
  question_key: z.string(),
  kind: z.enum(['review', 'question']),
  answer: z.unknown(),
  run_id: z.coerce.number().nullable(),
  created_at: z.date(),
});

export class KnexModelAnswerRepository implements ModelAnswerRepository {
  readonly #db: Knex;

  constructor(db: Knex) {
    this.#db = db;
  }

  async get(key: AnswerKey): Promise<CachedAnswer | null> {
    const raw: unknown = await this.#db('model_answers')
      .where({
        match_id: key.matchId,
        player_slot: key.playerSlot ?? -1,
        metrics_version: key.metricsVersion,
        generator: key.generator,
        question_key: key.questionKey,
      })
      .first();
    if (raw === undefined) return null;
    const row = answerRow.parse(raw);
    return {
      key: { ...key },
      kind: row.kind,
      answer: row.answer,
      runId: row.run_id,
      createdAt: row.created_at,
    };
  }

  async put(answer: CachedAnswer): Promise<void> {
    await this.#db('model_answers')
      .insert({
        match_id: answer.key.matchId,
        player_slot: answer.key.playerSlot ?? -1,
        metrics_version: answer.key.metricsVersion,
        generator: answer.key.generator,
        question_key: answer.key.questionKey,
        kind: answer.kind,
        answer: JSON.stringify(answer.answer),
        run_id: answer.runId,
        created_at: answer.createdAt,
      })
      .onConflict(['match_id', 'player_slot', 'metrics_version', 'generator', 'question_key'])
      .merge();
  }
}
