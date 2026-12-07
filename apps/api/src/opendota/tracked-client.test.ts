import { describe, expect, it, vi } from 'vitest';
import { NotFoundError, RetryableError } from '../http-client/index.ts';
import { matchSchema } from './match-schema.ts';
import { TrackedOpenDotaClient, type OpenDotaApi } from './tracked-client.ts';

const T0 = new Date('2026-12-07T10:00:00Z');
const now = () => T0;

function fake(): { [K in keyof OpenDotaApi]: ReturnType<typeof vi.fn<OpenDotaApi[K]>> } {
  return {
    getMatch: vi.fn<OpenDotaApi['getMatch']>(),
    requestParse: vi.fn<OpenDotaApi['requestParse']>(),
    getParseJob: vi.fn<OpenDotaApi['getParseJob']>(),
    getConstants: vi.fn<OpenDotaApi['getConstants']>(),
  };
}

const match = matchSchema.parse({
  match_id: 1,
  start_time: 1,
  duration: 1,
  radiant_win: true,
  game_mode: 1,
  lobby_type: 0,
  version: null,
  players: [],
});

describe('TrackedOpenDotaClient', () => {
  it('passes calls through and logs each one with its rate limit', async () => {
    const api = fake();
    api.getMatch.mockResolvedValue({
      match,
      raw: '{}',
      rateLimit: { remainingMinute: 59, remainingDay: 2999 },
    });
    api.requestParse.mockResolvedValue({
      job: { jobId: 5 },
      rateLimit: { remainingMinute: 49, remainingDay: 2989 },
    });
    const onCall = vi.fn();
    const client = new TrackedOpenDotaClient(api, { now, onCall });

    expect((await client.getMatch(1)).match).toBe(match);
    await client.requestParse(1);

    expect(api.getMatch).toHaveBeenCalledWith(1);
    expect(client.calls).toEqual([
      {
        method: 'getMatch',
        at: T0,
        outcome: 'match 1, version null',
        rateLimit: { remainingMinute: 59, remainingDay: 2999 },
      },
      {
        method: 'requestParse',
        at: T0,
        outcome: 'job 5',
        rateLimit: { remainingMinute: 49, remainingDay: 2989 },
      },
    ]);
    expect(onCall).toHaveBeenCalledTimes(2);
    expect(client.lastRateLimit).toEqual({ remainingMinute: 49, remainingDay: 2989 });
  });

  it('describes a parse job as finished or pending', async () => {
    const api = fake();
    const rateLimit = { remainingMinute: 1, remainingDay: 1 };
    api.getParseJob
      .mockResolvedValueOnce({ state: { status: 'pending', job: { attempts: 1 } }, rateLimit })
      .mockResolvedValueOnce({ state: { status: 'finished' }, rateLimit });
    const client = new TrackedOpenDotaClient(api, { now });

    await client.getParseJob(5);
    await client.getParseJob(5);

    expect(client.calls.map((call) => call.outcome)).toEqual([
      'pending {"attempts":1}',
      'finished (null)',
    ]);
  });

  it('cuts a long pending job short', async () => {
    const api = fake();
    api.getParseJob.mockResolvedValue({
      state: { status: 'pending', job: { data: 'x'.repeat(1000) } },
      rateLimit: { remainingMinute: 1, remainingDay: 1 },
    });
    const client = new TrackedOpenDotaClient(api, { now });

    await client.getParseJob(5);

    expect(client.calls[0]?.outcome).toHaveLength('pending '.length + 300 + 3);
  });

  it('logs an error with the rate limit from its headers and throws it again', async () => {
    const api = fake();
    const headers = new Headers({
      'x-rate-limit-remaining-minute': '0',
      'x-rate-limit-remaining-day': '2500',
    });
    api.getMatch.mockRejectedValue(
      new RetryableError('answered HTTP 429', { status: 429, headers }),
    );
    const client = new TrackedOpenDotaClient(api, { now });

    await expect(client.getMatch(1)).rejects.toThrow(RetryableError);

    expect(client.calls[0]).toMatchObject({
      method: 'getMatch',
      outcome: 'RetryableError: answered HTTP 429',
      rateLimit: { remainingMinute: 0, remainingDay: 2500 },
    });
  });

  it('keeps the last rate limit it saw when a later call had none', async () => {
    const api = fake();
    api.getConstants.mockResolvedValue({
      constants: {},
      raw: '{}',
      rateLimit: { remainingMinute: 40, remainingDay: 2000 },
    });
    api.getMatch.mockRejectedValue(new NotFoundError('gone'));
    const client = new TrackedOpenDotaClient(api, { now });

    await client.getConstants('heroes');
    await expect(client.getMatch(1)).rejects.toThrow(NotFoundError);

    expect(client.calls).toHaveLength(2);
    expect(client.lastRateLimit).toEqual({ remainingMinute: 40, remainingDay: 2000 });
  });

  it('has no rate limit before any call', () => {
    expect(new TrackedOpenDotaClient(fake(), { now }).lastRateLimit).toBeNull();
  });
});
