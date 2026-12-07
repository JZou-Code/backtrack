import type { Knex } from 'knex';
import { z } from 'zod';
import type { MatchRepository } from '../matches/index.ts';
import type { MatchMetrics } from '../metrics/index.ts';

// One row of the match_metrics table.
export interface MatchMetricsRecord {
  matchId: number;
  metricsVersion: number;
  constantsPatch: string | null;
  computedAt: Date;
  metrics: MatchMetrics;
}

export interface MatchMetricsRepository {
  // Inserts the metrics of a match or replaces the ones stored.
  save(record: MatchMetricsRecord): Promise<void>;
  get(matchId: number): Promise<MatchMetricsRecord | null>;
}

export class UnknownMatchError extends Error {
  override name = 'UnknownMatchError';
}

export class InMemoryMatchMetricsRepository implements MatchMetricsRepository {
  readonly #matches: Pick<MatchRepository, 'get'>;
  readonly #records = new Map<number, MatchMetricsRecord>();

  constructor(matches: Pick<MatchRepository, 'get'>) {
    this.#matches = matches;
  }

  async save(record: MatchMetricsRecord): Promise<void> {
    if ((await this.#matches.get(record.matchId)) === null) {
      throw new UnknownMatchError(`no match ${record.matchId}`);
    }
    this.#records.set(record.matchId, structuredClone(record));
  }

  get(matchId: number): Promise<MatchMetricsRecord | null> {
    const record = this.#records.get(matchId);
    return Promise.resolve(record === undefined ? null : structuredClone(record));
  }
}

// pg returns bigint columns as strings.
const bigint = z
  .union([z.number(), z.string().regex(/^\d+$/)])
  .transform(Number)
  .refine(Number.isSafeInteger, 'a bigint column is past the safe integer range');

const recordSchema = z.object({
  match_id: bigint,
  metrics_version: z.number(),
  constants_patch: z.string().nullable(),
  computed_at: z.date(),
  metrics: z.looseObject({ metricsVersion: z.number(), matchId: z.number() }),
});

export class KnexMatchMetricsRepository implements MatchMetricsRepository {
  readonly #db: Knex;

  constructor(db: Knex) {
    this.#db = db;
  }

  async save(record: MatchMetricsRecord): Promise<void> {
    try {
      await this.#db('match_metrics')
        .insert({
          match_id: record.matchId,
          metrics_version: record.metricsVersion,
          constants_patch: record.constantsPatch,
          computed_at: record.computedAt,
          metrics: JSON.stringify(record.metrics),
        })
        .onConflict('match_id')
        .merge();
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === '23503') {
        throw new UnknownMatchError(`no match ${record.matchId}`, { cause: error });
      }
      throw error;
    }
  }

  async get(matchId: number): Promise<MatchMetricsRecord | null> {
    const row: unknown = await this.#db('match_metrics').where('match_id', matchId).first();
    if (row === undefined) return null;
    const parsed = recordSchema.parse(row);
    return {
      matchId: parsed.match_id,
      metricsVersion: parsed.metrics_version,
      constantsPatch: parsed.constants_patch,
      computedAt: parsed.computed_at,
      // Written by this code. metrics_version says which shape it has.
      metrics: parsed.metrics as unknown as MatchMetrics,
    };
  }
}
