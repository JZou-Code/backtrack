import { beforeEach, describe, expect, it } from 'vitest';
import { toMatchRows, matchBlobKey, type MatchRepository } from '../../matches/index.ts';
import { fixtureMatch } from '../../test-support/index.ts';
import {
  normaliseQuestion,
  UnknownMatchError,
  type ModelAnswerRepository,
  type ModelRunRecord,
  type ModelRunRepository,
} from './repository.ts';

export interface RunRepositories {
  matches: MatchRepository;
  runs: ModelRunRepository;
  answers: ModelAnswerRepository;
}

const MATCH = 9124853730;
const T0 = new Date('2026-12-08T10:00:00Z');
const T1 = new Date('2026-12-08T11:00:00Z');

export function run(fields: Partial<ModelRunRecord> = {}): ModelRunRecord {
  return {
    matchId: MATCH,
    playerSlot: 2,
    kind: 'review',
    generator: 'review-p4+scripted',
    question: null,
    toolCalls: [{ name: 'deaths', input: { player: 2 }, ok: true, resultChars: 410 }],
    inputTokens: 5200,
    outputTokens: 900,
    cacheReadTokens: 3000,
    cacheWriteTokens: 4100,
    costUsd: 0.0634,
    outcome: 'answered',
    reason: null,
    dropped: [],
    droppedIds: [{ where: 'finding', index: 1, id: 'e99' }],
    turns: 2,
    turnUsage: [
      { inputTokens: 900, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 4000 },
      { inputTokens: 100, outputTokens: 150, cacheReadTokens: 4000, cacheWriteTokens: 300 },
    ],
    answer: { turningPoints: [] },
    durationMs: 1234,
    createdAt: T0,
    ...fields,
  };
}

export function runRepositoryContract(name: string, open: () => Promise<RunRepositories>): void {
  describe(`model run repositories (${name})`, () => {
    let repos: RunRepositories;

    beforeEach(async () => {
      repos = await open();
      const rows = toMatchRows(fixtureMatch('match-parsed.json'), {
        rawBlobKey: matchBlobKey(MATCH),
        fetchedAt: T0,
        patchNumber: null,
      });
      await repos.matches.save(rows.match, rows.players);
    });

    it('records a run and lists the runs of a match, newest first', async () => {
      const first = await repos.runs.record(run());
      const second = await repos.runs.record(
        run({
          createdAt: T1,
          kind: 'question',
          question: 'How did my lane go?',
          costUsd: null,
          outcome: 'failed',
          reason: 'x',
          answer: null,
        }),
      );

      const listed = await repos.runs.listForMatch(MATCH);

      expect(listed.map((r) => r.id)).toEqual([second, first]);
      expect(listed[1]).toEqual({ ...run(), id: first });
      expect(listed[0]).toMatchObject({
        kind: 'question',
        costUsd: null,
        answer: null,
        outcome: 'failed',
      });
    });

    it('refuses a run for a match it does not have', async () => {
      await expect(repos.runs.record(run({ matchId: 1 }))).rejects.toThrow(UnknownMatchError);
    });

    it('keeps one answer per match, player, metrics version, generator and question', async () => {
      const key = {
        matchId: MATCH,
        playerSlot: 2,
        metricsVersion: 4,
        generator: 'g',
        questionKey: '',
      };
      const runId = await repos.runs.record(run());
      await repos.answers.put({ key, kind: 'review', answer: { a: 1 }, runId, createdAt: T0 });
      await repos.answers.put({ key, kind: 'review', answer: { a: 2 }, runId, createdAt: T1 });

      expect(await repos.answers.get(key)).toEqual({
        key,
        kind: 'review',
        answer: { a: 2 },
        runId,
        createdAt: T1,
      });
      expect(await repos.answers.get({ ...key, metricsVersion: 5 })).toBeNull();
      expect(await repos.answers.get({ ...key, playerSlot: null })).toBeNull();
      expect(
        await repos.answers.get({ ...key, questionKey: normaliseQuestion('How did my lane go?') }),
      ).toBeNull();
    });

    it('keeps the review without a player apart from the one with a player', async () => {
      const key = {
        matchId: MATCH,
        playerSlot: null,
        metricsVersion: 4,
        generator: 'g',
        questionKey: '',
      };
      await repos.answers.put({
        key,
        kind: 'review',
        answer: { none: true },
        runId: null,
        createdAt: T0,
      });

      expect((await repos.answers.get(key))?.answer).toEqual({ none: true });
    });
  });
}
