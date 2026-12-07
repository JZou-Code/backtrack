import type { MatchJob, MatchJobChanges, MatchJobExpectation } from './jobs.ts';
import type { MatchPlayerRow, MatchRow } from './rows.ts';

export interface MatchStart {
  matchId: number;
  startTime: Date;
}

export interface PatchNumberUpdate {
  matchId: number;
  patchNumber: string;
}

export interface MatchRepository {
  // Inserts or refreshes the match and its players in one transaction.
  // A player slot that is not in the list is removed.
  save(match: MatchRow, players: readonly MatchPlayerRow[]): Promise<void>;
  get(matchId: number): Promise<MatchRow | null>;
  // Ordered by player slot.
  listPlayers(matchId: number): Promise<MatchPlayerRow[]>;
  // Matches whose patch_number is null, ordered by match id.
  listWithoutPatch(): Promise<MatchStart[]>;
  // Sets patch_number only where it is still null. Returns how many matches changed.
  setPatchNumbers(updates: readonly PatchNumberUpdate[]): Promise<number>;
}

export interface MatchJobRepository {
  get(matchId: number): Promise<MatchJob | null>;
  // Creates the job as queued if it does not exist, and returns the job as it is now.
  create(matchId: number, now: Date): Promise<MatchJob>;
  // Creates the job as queued. Returns null, and changes nothing, when the match already has one.
  insert(matchId: number, now: Date): Promise<MatchJob | null>;
  // Jobs that are queued or parse_requested, by match id.
  listOpen(): Promise<MatchJob[]>;
  // Moves a failed or done_unparsed job back to queued, as if new, when it still matches the
  // expectation. Returns null when it did not. Whether it may be retried is the caller's rule.
  reopen(matchId: number, expected: MatchJobExpectation, now: Date): Promise<MatchJob | null>;
  // Applies the changes only if the job still matches the expectation. Returns null if it did not.
  // Throws JobTransitionError for a move the state machine does not allow.
  update(
    matchId: number,
    expected: MatchJobExpectation,
    changes: MatchJobChanges,
    now: Date,
  ): Promise<MatchJob | null>;
}
