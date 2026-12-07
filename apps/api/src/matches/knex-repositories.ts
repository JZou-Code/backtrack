import type { Knex } from 'knex';
import { z } from 'zod';
import {
  checkJobMove,
  MATCH_JOB_STATUSES,
  REOPEN_CHANGES,
  REOPENABLE_STATUSES,
  type MatchJob,
  type MatchJobChanges,
  type MatchJobExpectation,
} from './jobs.ts';
import type {
  MatchJobRepository,
  MatchRepository,
  MatchStart,
  PatchNumberUpdate,
} from './repositories.ts';
import type { MatchPlayerRow, MatchRow } from './rows.ts';

// pg returns bigint columns as strings.
const bigint = z
  .union([z.number(), z.string().regex(/^-?\d+$/)])
  .transform(Number)
  .refine(Number.isSafeInteger, 'a bigint column is past the safe integer range');

const numbers = z.array(z.number()).nullable();

const matchStartRecord = z.object({ match_id: bigint, start_time: z.date() });
const timedEvents = z.array(z.looseObject({ time: z.number(), key: z.string() })).nullable();

const matchRecord = z
  .object({
    match_id: bigint,
    start_time: z.date(),
    duration_seconds: z.number(),
    radiant_win: z.boolean(),
    game_mode: z.number(),
    lobby_type: z.number(),
    opendota_patch_id: z.number().nullable(),
    patch_number: z.string().nullable(),
    is_parsed: z.boolean(),
    raw_blob_key: z.string(),
    fetched_at: z.date(),
  })
  .transform((row): MatchRow => ({
    matchId: row.match_id,
    startTime: row.start_time,
    durationSeconds: row.duration_seconds,
    radiantWin: row.radiant_win,
    gameMode: row.game_mode,
    lobbyType: row.lobby_type,
    opendotaPatchId: row.opendota_patch_id,
    patchNumber: row.patch_number,
    isParsed: row.is_parsed,
    rawBlobKey: row.raw_blob_key,
    fetchedAt: row.fetched_at,
  }));

const playerRecord = z
  .object({
    match_id: bigint,
    player_slot: z.number(),
    account_id: bigint.nullable(),
    hero_id: z.number(),
    is_radiant: z.boolean(),
    kills: z.number(),
    deaths: z.number(),
    assists: z.number(),
    last_hits: z.number(),
    denies: z.number(),
    gold_per_min: z.number(),
    xp_per_min: z.number(),
    net_worth: z.number(),
    level: z.number(),
    lane_role: z.number().nullable(),
    rank_tier: z.number().nullable(),
    gold_t: numbers,
    xp_t: numbers,
    lh_t: numbers,
    dn_t: numbers,
    purchase_log: timedEvents,
    kills_log: timedEvents,
    deaths_log: timedEvents,
  })
  .transform((row): MatchPlayerRow => ({
    matchId: row.match_id,
    playerSlot: row.player_slot,
    accountId: row.account_id,
    heroId: row.hero_id,
    isRadiant: row.is_radiant,
    kills: row.kills,
    deaths: row.deaths,
    assists: row.assists,
    lastHits: row.last_hits,
    denies: row.denies,
    goldPerMin: row.gold_per_min,
    xpPerMin: row.xp_per_min,
    netWorth: row.net_worth,
    level: row.level,
    laneRole: row.lane_role,
    rankTier: row.rank_tier,
    goldT: row.gold_t,
    xpT: row.xp_t,
    lhT: row.lh_t,
    dnT: row.dn_t,
    purchaseLog: row.purchase_log,
    killsLog: row.kills_log,
    deathsLog: row.deaths_log,
  }));

const jobRecord = z
  .object({
    match_id: bigint,
    status: z.enum(MATCH_JOB_STATUSES),
    parse_job_id: bigint.nullable(),
    attempts: z.number(),
    last_error: z.string().nullable(),
    next_check_at: z.date().nullable(),
    parse_finished_at: z.date().nullable(),
    created_at: z.date(),
    updated_at: z.date(),
  })
  .transform((row): MatchJob => ({
    matchId: row.match_id,
    status: row.status,
    parseJobId: row.parse_job_id,
    attempts: row.attempts,
    lastError: row.last_error,
    nextCheckAt: row.next_check_at,
    parseFinishedAt: row.parse_finished_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

// pg writes a JS array as a Postgres array, so jsonb values go in as JSON text.
function json(value: unknown[] | null): string | null {
  return value === null ? null : JSON.stringify(value);
}

function toMatchRecord(match: MatchRow) {
  return {
    match_id: match.matchId,
    start_time: match.startTime,
    duration_seconds: match.durationSeconds,
    radiant_win: match.radiantWin,
    game_mode: match.gameMode,
    lobby_type: match.lobbyType,
    opendota_patch_id: match.opendotaPatchId,
    patch_number: match.patchNumber,
    is_parsed: match.isParsed,
    raw_blob_key: match.rawBlobKey,
    fetched_at: match.fetchedAt,
  };
}

function toPlayerRecord(player: MatchPlayerRow) {
  return {
    match_id: player.matchId,
    player_slot: player.playerSlot,
    account_id: player.accountId,
    hero_id: player.heroId,
    is_radiant: player.isRadiant,
    kills: player.kills,
    deaths: player.deaths,
    assists: player.assists,
    last_hits: player.lastHits,
    denies: player.denies,
    gold_per_min: player.goldPerMin,
    xp_per_min: player.xpPerMin,
    net_worth: player.netWorth,
    level: player.level,
    lane_role: player.laneRole,
    rank_tier: player.rankTier,
    gold_t: json(player.goldT),
    xp_t: json(player.xpT),
    lh_t: json(player.lhT),
    dn_t: json(player.dnT),
    purchase_log: json(player.purchaseLog),
    kills_log: json(player.killsLog),
    deaths_log: json(player.deathsLog),
  };
}

function toJobColumns(changes: MatchJobChanges): Record<string, unknown> {
  const columns: Record<string, unknown> = {
    status: changes.status,
    parse_job_id: changes.parseJobId,
    attempts: changes.attempts,
    last_error: changes.lastError,
    next_check_at: changes.nextCheckAt,
    parse_finished_at: changes.parseFinishedAt,
  };
  return Object.fromEntries(Object.entries(columns).filter(([, value]) => value !== undefined));
}

export class KnexMatchRepository implements MatchRepository {
  readonly #db: Knex;

  constructor(db: Knex) {
    this.#db = db;
  }

  async save(match: MatchRow, players: readonly MatchPlayerRow[]): Promise<void> {
    if (players.some((player) => player.matchId !== match.matchId)) {
      throw new Error('every player must belong to the match being saved');
    }
    const slots = players.map((player) => player.playerSlot);
    await this.#db.transaction(async (trx) => {
      await trx('matches').insert(toMatchRecord(match)).onConflict('match_id').merge();
      await trx('match_players')
        .where('match_id', match.matchId)
        .whereNotIn('player_slot', slots)
        .delete();
      if (players.length > 0) {
        await trx('match_players')
          .insert(players.map(toPlayerRecord))
          .onConflict(['match_id', 'player_slot'])
          .merge();
      }
    });
  }

  async get(matchId: number): Promise<MatchRow | null> {
    const row: unknown = await this.#db('matches').where('match_id', matchId).first();
    return row === undefined ? null : matchRecord.parse(row);
  }

  async listPlayers(matchId: number): Promise<MatchPlayerRow[]> {
    const rows: unknown[] = await this.#db('match_players')
      .where('match_id', matchId)
      .orderBy('player_slot');
    return rows.map((row) => playerRecord.parse(row));
  }

  async listWithoutPatch(): Promise<MatchStart[]> {
    const rows: unknown[] = await this.#db('matches')
      .select('match_id', 'start_time')
      .whereNull('patch_number')
      .orderBy('match_id');
    return rows.map((row) => {
      const parsed = matchStartRecord.parse(row);
      return { matchId: parsed.match_id, startTime: parsed.start_time };
    });
  }

  async setPatchNumbers(updates: readonly PatchNumberUpdate[]): Promise<number> {
    if (updates.length === 0) return 0;
    return this.#db.transaction(async (trx) => {
      let changed = 0;
      for (const { matchId, patchNumber } of updates) {
        changed += await trx('matches')
          .where('match_id', matchId)
          .whereNull('patch_number')
          .update({ patch_number: patchNumber });
      }
      return changed;
    });
  }
}

export class KnexMatchJobRepository implements MatchJobRepository {
  readonly #db: Knex;

  constructor(db: Knex) {
    this.#db = db;
  }

  async get(matchId: number): Promise<MatchJob | null> {
    const row: unknown = await this.#db('match_jobs').where('match_id', matchId).first();
    return row === undefined ? null : jobRecord.parse(row);
  }

  async create(matchId: number, now: Date): Promise<MatchJob> {
    await this.#db('match_jobs')
      .insert({
        match_id: matchId,
        status: 'queued',
        attempts: 0,
        created_at: now,
        updated_at: now,
      })
      .onConflict('match_id')
      .ignore();
    const job = await this.get(matchId);
    if (job === null) throw new Error(`match job ${matchId} was not created`);
    return job;
  }

  async insert(matchId: number, now: Date): Promise<MatchJob | null> {
    const rows: unknown[] = await this.#db('match_jobs')
      .insert({
        match_id: matchId,
        status: 'queued',
        attempts: 0,
        created_at: now,
        updated_at: now,
      })
      .onConflict('match_id')
      .ignore()
      .returning('*');
    const [row] = rows;
    return row === undefined ? null : jobRecord.parse(row);
  }

  async listOpen(): Promise<MatchJob[]> {
    const rows: unknown[] = await this.#db('match_jobs')
      .whereIn('status', ['queued', 'parse_requested'])
      .orderBy('match_id');
    return rows.map((row) => jobRecord.parse(row));
  }

  async reopen(
    matchId: number,
    expected: MatchJobExpectation,
    now: Date,
  ): Promise<MatchJob | null> {
    if (!REOPENABLE_STATUSES.includes(expected.status)) return null;
    const rows: unknown[] = await this.#db('match_jobs')
      .where({ match_id: matchId, status: expected.status, attempts: expected.attempts })
      .update({ ...toJobColumns({ ...REOPEN_CHANGES }), updated_at: now })
      .returning('*');
    const [row] = rows;
    return row === undefined ? null : jobRecord.parse(row);
  }

  async update(
    matchId: number,
    expected: MatchJobExpectation,
    changes: MatchJobChanges,
    now: Date,
  ): Promise<MatchJob | null> {
    checkJobMove(expected.status, changes);
    const rows: unknown[] = await this.#db('match_jobs')
      .where({ match_id: matchId, status: expected.status, attempts: expected.attempts })
      .update({ ...toJobColumns(changes), updated_at: now })
      .returning('*');
    const [row] = rows;
    return row === undefined ? null : jobRecord.parse(row);
  }
}
