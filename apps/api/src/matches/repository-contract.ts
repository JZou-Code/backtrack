import { beforeEach, describe, expect, it } from 'vitest';
import { JobTransitionError } from './jobs.ts';
import type { MatchJobRepository, MatchRepository } from './repositories.ts';
import { fixtureRows } from './test-rows.ts';

export interface Repositories {
  matches: MatchRepository;
  jobs: MatchJobRepository;
}

const MATCH_ID = 9124853730;
const T0 = new Date('2026-12-07T10:00:00Z');
const T1 = new Date('2026-12-07T10:00:10Z');
const T2 = new Date('2026-12-07T10:00:30Z');

// The behaviour every implementation must share. Run on the in-memory ones by npm test
// and on the knex ones by npm run test:db.
export function repositoryContract(name: string, open: () => Promise<Repositories>): void {
  describe(`${name} matches`, () => {
    let repos: Repositories;

    beforeEach(async () => {
      repos = await open();
    });

    it('returns null and no players for a match it does not have', async () => {
      expect(await repos.matches.get(MATCH_ID)).toBeNull();
      expect(await repos.matches.listPlayers(MATCH_ID)).toEqual([]);
    });

    it('reads back a parsed match and its players as saved', async () => {
      const { match, players } = fixtureRows('match-parsed.json');

      await repos.matches.save(match, players);

      expect(await repos.matches.get(MATCH_ID)).toEqual(match);
      expect(await repos.matches.listPlayers(MATCH_ID)).toEqual(players);
    });

    it('reads back an unparsed match with null time series and a null account', async () => {
      const { match, players } = fixtureRows('match-unparsed.json');

      await repos.matches.save(match, players);

      const saved = await repos.matches.listPlayers(MATCH_ID);
      expect(saved).toEqual(players);
      expect(saved[1]?.accountId).toBeNull();
      expect(saved[0]?.goldT).toBeNull();
    });

    it('refreshes a match saved twice and keeps one set of players', async () => {
      const unparsed = fixtureRows('match-unparsed.json', T0);
      const parsed = fixtureRows('match-parsed.json', T1);

      await repos.matches.save(unparsed.match, unparsed.players);
      await repos.matches.save(parsed.match, parsed.players);

      expect(await repos.matches.get(MATCH_ID)).toEqual(parsed.match);
      expect(await repos.matches.listPlayers(MATCH_ID)).toEqual(parsed.players);
    });

    it('removes a player slot that is not in the new list', async () => {
      const { match, players } = fixtureRows('match-parsed.json');
      await repos.matches.save(match, players);

      await repos.matches.save(match, players.slice(0, 1));

      expect((await repos.matches.listPlayers(MATCH_ID)).map((p) => p.playerSlot)).toEqual([0]);
    });

    it('lists players by slot', async () => {
      const { match, players } = fixtureRows('match-parsed.json');

      await repos.matches.save(match, [...players].reverse());

      expect((await repos.matches.listPlayers(MATCH_ID)).map((p) => p.playerSlot)).toEqual([
        0, 128,
      ]);
    });

    it('refuses a player that belongs to another match', async () => {
      const { match, players } = fixtureRows('match-parsed.json');
      const stray = { ...players[0], matchId: 1 } as (typeof players)[number];

      await expect(repos.matches.save(match, [stray])).rejects.toThrow(
        'every player must belong to the match being saved',
      );
      expect(await repos.matches.get(MATCH_ID)).toBeNull();
    });

    it('lists the matches without a patch number, by match id', async () => {
      const a = fixtureRows('match-parsed.json');
      const b = fixtureRows('match-unparsed.json');
      await repos.matches.save({ ...a.match, matchId: 30, patchNumber: null }, []);
      await repos.matches.save({ ...b.match, matchId: 10, patchNumber: null }, []);
      await repos.matches.save({ ...b.match, matchId: 20, patchNumber: '7.42a' }, []);

      expect(await repos.matches.listWithoutPatch()).toEqual([
        { matchId: 10, startTime: b.match.startTime },
        { matchId: 30, startTime: a.match.startTime },
      ]);
    });

    it('sets patch numbers only where they are still null', async () => {
      const { match } = fixtureRows('match-parsed.json');
      await repos.matches.save({ ...match, matchId: 10, patchNumber: null }, []);
      await repos.matches.save({ ...match, matchId: 20, patchNumber: '7.42' }, []);

      const changed = await repos.matches.setPatchNumbers([
        { matchId: 10, patchNumber: '7.42a' },
        { matchId: 20, patchNumber: '7.42a' },
        { matchId: 99, patchNumber: '7.42a' },
      ]);

      expect(changed).toBe(1);
      expect((await repos.matches.get(10))?.patchNumber).toBe('7.42a');
      expect((await repos.matches.get(20))?.patchNumber).toBe('7.42');
      expect(await repos.matches.listWithoutPatch()).toEqual([]);
      expect(await repos.matches.setPatchNumbers([])).toBe(0);
    });
  });

  describe(`${name} match jobs`, () => {
    let repos: Repositories;

    beforeEach(async () => {
      repos = await open();
    });

    it('returns null for a job it does not have', async () => {
      expect(await repos.jobs.get(MATCH_ID)).toBeNull();
    });

    it('creates a job as queued', async () => {
      const job = await repos.jobs.create(MATCH_ID, T0);

      expect(job).toEqual({
        matchId: MATCH_ID,
        status: 'queued',
        parseJobId: null,
        attempts: 0,
        lastError: null,
        nextCheckAt: null,
        parseFinishedAt: null,
        createdAt: T0,
        updatedAt: T0,
      });
      expect(await repos.jobs.get(MATCH_ID)).toEqual(job);
    });

    it('inserts a new job, and inserts nothing for a match that has one', async () => {
      const inserted = await repos.jobs.insert(MATCH_ID, T0);

      expect(inserted).toMatchObject({ matchId: MATCH_ID, status: 'queued', createdAt: T0 });
      expect(await repos.jobs.insert(MATCH_ID, T1)).toBeNull();
      expect((await repos.jobs.get(MATCH_ID))?.createdAt).toEqual(T0);
    });

    it('lists the jobs that are not final, by match id', async () => {
      await repos.jobs.create(30, T0);
      await repos.jobs.create(10, T0);
      await repos.jobs.create(20, T0);
      await repos.jobs.update(
        10,
        { status: 'queued', attempts: 0 },
        { status: 'parse_requested' },
        T1,
      );
      await repos.jobs.update(20, { status: 'queued', attempts: 0 }, { status: 'done' }, T1);

      expect((await repos.jobs.listOpen()).map((job) => [job.matchId, job.status])).toEqual([
        [10, 'parse_requested'],
        [30, 'queued'],
      ]);
    });

    it('returns the existing job when asked to create it again', async () => {
      await repos.jobs.create(MATCH_ID, T0);
      await repos.jobs.update(
        MATCH_ID,
        { status: 'queued', attempts: 0 },
        { status: 'parse_requested', parseJobId: 709702908 },
        T1,
      );

      const again = await repos.jobs.create(MATCH_ID, T2);

      expect(again).toMatchObject({ status: 'parse_requested', parseJobId: 709702908 });
      expect(again.createdAt).toEqual(T0);
    });

    it('applies an update when the job is as expected and keeps the other fields', async () => {
      await repos.jobs.create(MATCH_ID, T0);

      const updated = await repos.jobs.update(
        MATCH_ID,
        { status: 'queued', attempts: 0 },
        { status: 'parse_requested', parseJobId: 709702908, nextCheckAt: T2 },
        T1,
      );

      expect(updated).toEqual({
        matchId: MATCH_ID,
        status: 'parse_requested',
        parseJobId: 709702908,
        attempts: 0,
        lastError: null,
        nextCheckAt: T2,
        parseFinishedAt: null,
        createdAt: T0,
        updatedAt: T1,
      });
      expect(await repos.jobs.get(MATCH_ID)).toEqual(updated);
    });

    it('moves a job through a whole parse: queued, parse_requested twice, done', async () => {
      await repos.jobs.create(MATCH_ID, T0);
      await repos.jobs.update(
        MATCH_ID,
        { status: 'queued', attempts: 0 },
        { status: 'parse_requested', parseJobId: 1 },
        T0,
      );
      await repos.jobs.update(
        MATCH_ID,
        { status: 'parse_requested', attempts: 0 },
        { attempts: 1, parseFinishedAt: T1 },
        T1,
      );
      const done = await repos.jobs.update(
        MATCH_ID,
        { status: 'parse_requested', attempts: 1 },
        { status: 'done', nextCheckAt: null },
        T2,
      );

      expect(done).toMatchObject({ status: 'done', attempts: 1, parseFinishedAt: T1 });
    });

    it('sets a field back to null', async () => {
      await repos.jobs.create(MATCH_ID, T0);
      await repos.jobs.update(
        MATCH_ID,
        { status: 'queued', attempts: 0 },
        { status: 'parse_requested', lastError: 'x', nextCheckAt: T1 },
        T0,
      );

      const updated = await repos.jobs.update(
        MATCH_ID,
        { status: 'parse_requested', attempts: 0 },
        { lastError: null, nextCheckAt: null },
        T1,
      );

      expect(updated).toMatchObject({ lastError: null, nextCheckAt: null });
    });

    it.each([
      ['status', { status: 'parse_requested', attempts: 0 }],
      ['attempts', { status: 'queued', attempts: 1 }],
    ] as const)('does nothing when the %s is not as expected', async (_field, expected) => {
      const created = await repos.jobs.create(MATCH_ID, T0);

      const result = await repos.jobs.update(MATCH_ID, expected, { status: 'failed' }, T1);

      expect(result).toBeNull();
      expect(await repos.jobs.get(MATCH_ID)).toEqual(created);
    });

    it('does nothing for a job it does not have', async () => {
      expect(
        await repos.jobs.update(
          MATCH_ID,
          { status: 'queued', attempts: 0 },
          { status: 'done' },
          T0,
        ),
      ).toBeNull();
    });

    it.each(['done', 'done_unparsed', 'failed'] as const)(
      'refuses to move a job out of %s',
      async (status) => {
        await repos.jobs.create(MATCH_ID, T0);
        await repos.jobs.update(MATCH_ID, { status: 'queued', attempts: 0 }, { status }, T0);

        await expect(
          repos.jobs.update(MATCH_ID, { status, attempts: 0 }, { status: 'queued' }, T1),
        ).rejects.toThrow(JobTransitionError);
        expect((await repos.jobs.get(MATCH_ID))?.status).toBe(status);
      },
    );

    it.each(['failed', 'done_unparsed'] as const)(
      'reopens a %s job as queued, with nothing left of the last run',
      async (status) => {
        await repos.jobs.create(MATCH_ID, T0);
        await repos.jobs.update(
          MATCH_ID,
          { status: 'queued', attempts: 0 },
          { status: 'parse_requested', parseJobId: 5, nextCheckAt: T1 },
          T0,
        );
        await repos.jobs.update(
          MATCH_ID,
          { status: 'parse_requested', attempts: 0 },
          { status, attempts: 3, lastError: 'it broke', parseFinishedAt: T1, nextCheckAt: null },
          T1,
        );

        const reopened = await repos.jobs.reopen(MATCH_ID, { status, attempts: 3 }, T2);

        expect(reopened).toEqual({
          matchId: MATCH_ID,
          status: 'queued',
          parseJobId: null,
          attempts: 0,
          lastError: null,
          nextCheckAt: null,
          parseFinishedAt: null,
          createdAt: T0,
          updatedAt: T2,
        });
        expect(await repos.jobs.get(MATCH_ID)).toEqual(reopened);
      },
    );

    it('reopens nothing that is not as expected, open, or done', async () => {
      await repos.jobs.create(MATCH_ID, T0);

      expect(await repos.jobs.reopen(MATCH_ID, { status: 'queued', attempts: 0 }, T1)).toBeNull();
      await repos.jobs.update(MATCH_ID, { status: 'queued', attempts: 0 }, { status: 'done' }, T1);
      expect(await repos.jobs.reopen(MATCH_ID, { status: 'done', attempts: 0 }, T2)).toBeNull();
      expect(await repos.jobs.reopen(MATCH_ID, { status: 'failed', attempts: 0 }, T2)).toBeNull();
      expect(await repos.jobs.reopen(999, { status: 'failed', attempts: 0 }, T2)).toBeNull();
      expect((await repos.jobs.get(MATCH_ID))?.status).toBe('done');
    });

    it('refuses to leave a queued job queued', async () => {
      await repos.jobs.create(MATCH_ID, T0);

      await expect(
        repos.jobs.update(MATCH_ID, { status: 'queued', attempts: 0 }, { attempts: 1 }, T1),
      ).rejects.toThrow(JobTransitionError);
    });
  });
}
