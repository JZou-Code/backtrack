import {
  applyJobChanges,
  checkJobMove,
  isFinalStatus,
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

export class InMemoryMatchRepository implements MatchRepository {
  readonly #matches = new Map<number, MatchRow>();
  readonly #players = new Map<number, MatchPlayerRow[]>();

  save(match: MatchRow, players: readonly MatchPlayerRow[]): Promise<void> {
    if (players.some((player) => player.matchId !== match.matchId)) {
      return Promise.reject(new Error('every player must belong to the match being saved'));
    }
    this.#matches.set(match.matchId, structuredClone(match));
    const bySlot = new Map(players.map((player) => [player.playerSlot, structuredClone(player)]));
    this.#players.set(
      match.matchId,
      [...bySlot.values()].sort((a, b) => a.playerSlot - b.playerSlot),
    );
    return Promise.resolve();
  }

  get(matchId: number): Promise<MatchRow | null> {
    const match = this.#matches.get(matchId);
    return Promise.resolve(match === undefined ? null : structuredClone(match));
  }

  listPlayers(matchId: number): Promise<MatchPlayerRow[]> {
    return Promise.resolve(structuredClone(this.#players.get(matchId) ?? []));
  }

  listWithoutPatch(): Promise<MatchStart[]> {
    return Promise.resolve(
      [...this.#matches.values()]
        .filter((match) => match.patchNumber === null)
        .sort((a, b) => a.matchId - b.matchId)
        .map((match) => ({ matchId: match.matchId, startTime: new Date(match.startTime) })),
    );
  }

  setPatchNumbers(updates: readonly PatchNumberUpdate[]): Promise<number> {
    let changed = 0;
    for (const { matchId, patchNumber } of updates) {
      const match = this.#matches.get(matchId);
      if (match === undefined || match.patchNumber !== null) continue;
      this.#matches.set(matchId, { ...match, patchNumber });
      changed += 1;
    }
    return Promise.resolve(changed);
  }
}

export class InMemoryMatchJobRepository implements MatchJobRepository {
  readonly #jobs = new Map<number, MatchJob>();

  get(matchId: number): Promise<MatchJob | null> {
    const job = this.#jobs.get(matchId);
    return Promise.resolve(job === undefined ? null : structuredClone(job));
  }

  create(matchId: number, now: Date): Promise<MatchJob> {
    const job: MatchJob = this.#jobs.get(matchId) ?? {
      matchId,
      status: 'queued',
      parseJobId: null,
      attempts: 0,
      lastError: null,
      nextCheckAt: null,
      parseFinishedAt: null,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    };
    this.#jobs.set(matchId, job);
    return Promise.resolve(structuredClone(job));
  }

  async insert(matchId: number, now: Date): Promise<MatchJob | null> {
    if (this.#jobs.has(matchId)) return null;
    return this.create(matchId, now);
  }

  listOpen(): Promise<MatchJob[]> {
    return Promise.resolve(
      structuredClone(
        [...this.#jobs.values()]
          .filter((job) => !isFinalStatus(job.status))
          .sort((a, b) => a.matchId - b.matchId),
      ),
    );
  }

  reopen(matchId: number, expected: MatchJobExpectation, now: Date): Promise<MatchJob | null> {
    const job = this.#jobs.get(matchId);
    if (
      job === undefined ||
      !REOPENABLE_STATUSES.includes(expected.status) ||
      job.status !== expected.status ||
      job.attempts !== expected.attempts
    ) {
      return Promise.resolve(null);
    }
    const reopened = applyJobChanges(job, { ...REOPEN_CHANGES }, new Date(now));
    this.#jobs.set(matchId, reopened);
    return Promise.resolve(structuredClone(reopened));
  }

  update(
    matchId: number,
    expected: MatchJobExpectation,
    changes: MatchJobChanges,
    now: Date,
  ): Promise<MatchJob | null> {
    return new Promise((resolve) => {
      checkJobMove(expected.status, changes);
      const job = this.#jobs.get(matchId);
      if (
        job === undefined ||
        job.status !== expected.status ||
        job.attempts !== expected.attempts
      ) {
        resolve(null);
        return;
      }
      const updated = applyJobChanges(job, structuredClone(changes), new Date(now));
      this.#jobs.set(matchId, updated);
      resolve(structuredClone(updated));
    });
  }
}
