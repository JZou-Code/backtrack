import type { MatchMetrics } from '@dota-postgame/shared';
import { describe, expect, it } from 'vitest';
import { workHandlers } from '../app/index.ts';
import { DEFAULT_RETRY_POLICY } from '../config/index.ts';
import { createNewJobLimiter, InMemoryCounterStore } from '../cost-controls/index.ts';
import { MATCH_NOT_FOUND, PARSE_NOT_REQUESTED_CAP } from '../matches/index.ts';
import { fixtureMatch, fixtureText, inMemoryWork } from '../test-support/index.ts';
import {
  getMatchPatchChanges,
  getMatchState,
  matchItemIds,
  retryMatch,
  submitMatch,
} from './match-api.ts';
import { MATCH_ID_MESSAGE, parseMatchIdParam, parseSubmitBody } from './match-id.ts';
import { matchImages, matchScore, toJobView } from './views.ts';
import { buildMatch, TEST_CONSTANTS } from '../metrics/test-match.ts';
import { cdnUrl, parseGameConstants, STEAM_CDN } from '../metrics/index.ts';

const MATCH_ID = 9124853730;

describe('parseSubmitBody', () => {
  it('reads a whole match id in range', () => {
    expect(parseSubmitBody({ matchId: MATCH_ID })).toEqual({
      ok: true,
      value: { matchId: MATCH_ID },
    });
    expect(parseSubmitBody({ matchId: 100_000_000_000 })).toMatchObject({ ok: true });
  });

  it.each([undefined, null, [], {}, { matchId: '1' }, { matchId: 0 }, { matchId: 2.5 }])(
    'refuses %j',
    (body) => {
      expect(parseSubmitBody(body)).toEqual({ ok: false, error: MATCH_ID_MESSAGE });
    },
  );
});

describe('parseMatchIdParam', () => {
  it('reads plain digits', () => {
    expect(parseMatchIdParam('42')).toEqual({ ok: true, value: 42 });
  });

  it.each(['', '0', '1e3', '0x10', '12.0', ' 1', '100000000001'])('refuses %j', (raw) => {
    expect(parseMatchIdParam(raw)).toEqual({ ok: false, error: MATCH_ID_MESSAGE });
  });
});

describe('toJobView', () => {
  it('writes times as ISO text and marks a job OpenDota has no match for, with when to retry', async () => {
    const { deps, now } = inMemoryWork();
    const created = await deps.jobs.create(MATCH_ID, now());
    const failed = await deps.jobs.update(
      MATCH_ID,
      { status: 'queued', attempts: 0 },
      { status: 'failed', lastError: MATCH_NOT_FOUND },
      now(),
    );
    if (failed === null) throw new Error('the update did not apply');

    expect(toJobView(created, now(), DEFAULT_RETRY_POLICY)).toMatchObject({
      status: 'queued',
      matchNotFound: false,
      parseNotRequested: false,
      retry: null,
      nextCheckAt: null,
      createdAt: now().toISOString(),
    });
    expect(toJobView(failed, now(), DEFAULT_RETRY_POLICY)).toMatchObject({
      status: 'failed',
      matchNotFound: true,
      retry: {
        allowed: false,
        retryAt: new Date(now().getTime() + 86_400_000).toISOString(),
        reason: 'OpenDota had no match with this id the last time it was asked',
      },
    });
  });

  it('marks a match whose parse the daily limits stopped', async () => {
    const { deps, now } = inMemoryWork();
    await deps.jobs.create(MATCH_ID, now());
    const held = await deps.jobs.update(
      MATCH_ID,
      { status: 'queued', attempts: 0 },
      { status: 'done_unparsed', lastError: PARSE_NOT_REQUESTED_CAP },
      now(),
    );
    if (held === null) throw new Error('the update did not apply');

    expect(toJobView(held, now(), DEFAULT_RETRY_POLICY)).toMatchObject({
      parseNotRequested: true,
      retry: { allowed: false },
    });
  });
});

describe('submitMatch and getMatchState', () => {
  it('creates one job and one message, and nothing more for the same match', async () => {
    const { deps, queue } = inMemoryWork();

    const first = await submitMatch({ matchId: MATCH_ID }, 'ip:a', deps);
    const second = await submitMatch({ matchId: MATCH_ID }, 'ip:a', deps);

    expect(first.kind).toBe('created');
    expect(second.kind).toBe('existing');
    expect(second.kind !== 'limited' && first.kind !== 'limited' && second.state).toEqual(
      first.kind !== 'limited' && first.state,
    );
    expect(queue.size).toBe(1);
  });

  it('counts only new jobs against the client limit; a stored match stays free to read', async () => {
    const work = inMemoryWork();
    const deps = {
      ...work.deps,
      newJobs: createNewJobLimiter(new InMemoryCounterStore(), {
        newJobsPerClient: 1,
        newJobsWindowSeconds: 3600,
      }),
    };

    expect((await submitMatch({ matchId: 1 }, 'ip:a', deps)).kind).toBe('created');
    expect((await submitMatch({ matchId: 1 }, 'ip:a', deps)).kind).toBe('existing');
    const refused = await submitMatch({ matchId: 2 }, 'ip:a', deps);
    expect(refused).toMatchObject({
      kind: 'limited',
      limit: { allowed: false, limit: 1, windowSeconds: 3600 },
    });
    expect((await submitMatch({ matchId: 2 }, 'ip:b', deps)).kind).toBe('created');
    expect(await deps.jobs.get(2)).not.toBeNull();
    expect(work.queue.size).toBe(2);
  });

  it('answers null for a match with no job', async () => {
    expect(await getMatchState(MATCH_ID, inMemoryWork().deps)).toBeNull();
  });

  it('reads the match from the stored blob once the match is stored', async () => {
    const work = inMemoryWork();
    work.openDotaApi.getMatch.mockResolvedValue({
      match: fixtureMatch('match-parsed.json'),
      raw: fixtureText('match-parsed.json'),
      rateLimit: { remainingMinute: 59, remainingDay: 2999 },
    });
    await submitMatch({ matchId: MATCH_ID }, 'ip:a', work.deps);
    const [received] = await work.queue.receive();
    if (received === undefined) throw new Error('no message');
    const handlers = workHandlers(work.deps);
    if (received.message.type !== 'process_match') throw new Error('unexpected message');
    await handlers.process_match(received.message);

    const state = await getMatchState(MATCH_ID, work.deps);

    expect(state?.job.status).toBe('done');
    expect(state?.match).toMatchObject({ matchId: MATCH_ID, isParsed: true, constantsPatch: null });
    expect(state?.match?.players[0]?.heroName).toMatch(/^hero \d+$/);
    expect(state?.metrics?.matchId).toBe(MATCH_ID);
  });
});

describe('matchScore', () => {
  const players = [{ kills: 5 }, { kills: 3 }, { kills: 4 }];

  it('uses the score OpenDota reports', () => {
    expect(matchScore(buildMatch(players, { radiant_score: 9, dire_score: 4 }))).toEqual({
      radiant: 9,
      dire: 4,
      source: 'match',
    });
  });

  it('sums the player kills when OpenDota reports 0 to 0 although players have kills', () => {
    expect(matchScore(buildMatch(players, { radiant_score: 0, dire_score: 0 }))).toEqual({
      radiant: 12,
      dire: 0,
      source: 'player_kills',
    });
  });

  it('sums the player kills when there is no score', () => {
    expect(matchScore(buildMatch(players))).toMatchObject({ source: 'player_kills' });
  });

  it('keeps a reported 0 to 0 when no player has a kill', () => {
    expect(matchScore(buildMatch([{}], { radiant_score: 0, dire_score: 0 }))).toEqual({
      radiant: 0,
      dire: 0,
      source: 'match',
    });
  });
});

describe('images', () => {
  it('puts the CDN in front of a path and refuses anything else', () => {
    expect(cdnUrl('/apps/dota2/images/dota_react/items/blink.png?t=1')).toBe(
      `${STEAM_CDN}/apps/dota2/images/dota_react/items/blink.png?t=1`,
    );
    expect(cdnUrl(null)).toBeNull();
    expect(cdnUrl('https://example.com/x.png')).toBeNull();
  });

  it('lists the heroes of the match and every item a player ended with or bought', () => {
    const constants = parseGameConstants(
      '7.42a',
      {
        '1': { id: 1, name: 'npc_dota_hero_antimage', img: '/h/am.png', icon: '/i/am.png' },
        '2': { id: 2, name: 'npc_dota_hero_axe' },
      },
      {
        blink: { id: 1, img: '/items/blink.png' },
        tango: { id: 44, img: '/items/tango.png' },
        mango: { id: 45, img: '/items/mango.png' },
        unseen: { id: 46, img: '/items/unseen.png' },
      },
    );
    const match = buildMatch([
      { item_0: 1, item_neutral: 999, purchase_log: [{ time: -80, key: 'tango' }] },
      { backpack_0: 45 },
    ]);

    expect(matchImages(match, constants)).toEqual({
      heroes: { '1': { portrait: `${STEAM_CDN}/h/am.png`, icon: `${STEAM_CDN}/i/am.png` } },
      items: {
        blink: `${STEAM_CDN}/items/blink.png`,
        mango: `${STEAM_CDN}/items/mango.png`,
        tango: `${STEAM_CDN}/items/tango.png`,
      },
    });
  });

  it('has no images without constants', () => {
    expect(matchImages(buildMatch([{ item_0: 1 }]), TEST_CONSTANTS)).toEqual({
      heroes: {},
      items: {},
    });
  });
});

describe('retryMatch', () => {
  async function failedJob(lastError: string) {
    const work = inMemoryWork();
    await work.deps.jobs.create(MATCH_ID, work.now());
    await work.deps.jobs.update(
      MATCH_ID,
      { status: 'queued', attempts: 0 },
      { status: 'failed', lastError },
      work.now(),
    );
    return work;
  }

  it('answers null for a match with no job', async () => {
    expect(await retryMatch(MATCH_ID, 'ip:a', inMemoryWork().deps)).toBeNull();
  });

  it('refuses with the reason and the time while it is too early', async () => {
    const work = await failedJob('HTTP 500');
    work.advance(60);

    const result = await retryMatch(MATCH_ID, 'ip:a', work.deps);

    expect(result).toMatchObject({
      kind: 'not_retryable',
      reason: 'the last try failed a short while ago',
      retryAt: new Date(work.now().getTime() + 540_000),
    });
    expect(work.queue.size).toBe(0);
  });

  it('reopens the job and queues it once the time has passed', async () => {
    const work = await failedJob('HTTP 500');
    work.advance(600);

    const result = await retryMatch(MATCH_ID, 'ip:a', work.deps);

    expect(result).toMatchObject({
      kind: 'retried',
      state: { job: { status: 'queued', lastError: null } },
    });
    expect(work.queue.size).toBe(1);
  });

  it('counts a retry against the client limit', async () => {
    const work = await failedJob('HTTP 500');
    work.advance(600);
    const deps = {
      ...work.deps,
      newJobs: createNewJobLimiter(new InMemoryCounterStore(), {
        newJobsPerClient: 0,
        newJobsWindowSeconds: 3600,
      }),
    };

    expect((await retryMatch(MATCH_ID, 'ip:a', deps))?.kind).toBe('limited');
    expect((await deps.jobs.get(MATCH_ID))?.status).toBe('failed');
  });

  it('never retries a done match', async () => {
    const work = inMemoryWork();
    await work.deps.jobs.create(MATCH_ID, work.now());
    await work.deps.jobs.update(
      MATCH_ID,
      { status: 'queued', attempts: 0 },
      { status: 'done' },
      work.now(),
    );

    expect(await retryMatch(MATCH_ID, 'ip:a', work.deps)).toMatchObject({
      kind: 'not_retryable',
      reason: 'this match cannot be tried again',
      retryAt: null,
    });
  });
});

describe('patch changes for a match', () => {
  it('takes every final item, neutral item and major item, without empty slots', () => {
    const match = buildMatch([
      { item_0: 1, item_1: 0, item_neutral: 46 },
      { item_0: 1, item_5: 2 },
    ]);
    const metrics = {
      players: [
        {
          itemTimings: {
            applies: true,
            value: {
              costThreshold: 2000,
              items: [{ key: 'reaver', name: 'Reaver', cost: 2800, time: 600 }],
              notInConstants: [],
            },
          },
        },
      ],
    } as unknown as MatchMetrics;

    expect(matchItemIds(match, null, TEST_CONSTANTS)).toEqual([1, 2, 46]);
    expect(matchItemIds(buildMatch([{}]), metrics, TEST_CONSTANTS)).toEqual([2]);
  });

  it('answers null for a match that is not stored', async () => {
    expect(await getMatchPatchChanges(MATCH_ID, inMemoryWork().deps)).toBeNull();
  });
});
