import { describe, expect, it } from 'vitest';
import { PARSE_NOT_REQUESTED_CAP, PARSE_NOT_REQUESTED_FLOOR } from '../matches/index.ts';
import { InMemoryCounterStore, windowStart } from './counters.ts';
import { createNewJobLimiter, createParseGate } from './limits.ts';

const at = (iso: string) => new Date(iso);

describe('InMemoryCounterStore', () => {
  it('counts up to the limit in a window and starts again in the next one', async () => {
    const store = new InMemoryCounterStore();
    const now = at('2026-12-08T10:15:00Z');

    expect(await store.take('k', 2, 3600, now)).toEqual({
      allowed: true,
      count: 1,
      resetAt: at('2026-12-08T11:00:00Z'),
    });
    expect((await store.take('k', 2, 3600, now)).allowed).toBe(true);
    expect(await store.take('k', 2, 3600, now)).toEqual({
      allowed: false,
      count: 2,
      resetAt: at('2026-12-08T11:00:00Z'),
    });
    expect((await store.take('other', 2, 3600, now)).allowed).toBe(true);
    expect((await store.take('k', 2, 3600, at('2026-12-08T11:00:00Z'))).count).toBe(1);
  });

  it('starts a day window at midnight UTC', () => {
    expect(windowStart(at('2026-12-08T23:59:59Z'), 86400)).toEqual(at('2026-12-08T00:00:00Z'));
  });
});

describe('createParseGate', () => {
  const limits = { parsesPerDay: 2, openDotaDailyFloor: 1000 };

  it('allows parses up to the daily cap across all clients, then refuses until the next UTC day', async () => {
    const gate = createParseGate(new InMemoryCounterStore(), limits);
    const rate = { remainingMinute: 50, remainingDay: 2500 };
    const now = at('2026-12-08T10:00:00Z');

    expect(await gate.request(now, rate)).toEqual({ allowed: true });
    expect(await gate.request(now, rate)).toEqual({ allowed: true });
    expect(await gate.request(now, rate)).toEqual({
      allowed: false,
      reason: PARSE_NOT_REQUESTED_CAP,
    });
    expect(await gate.request(at('2026-12-09T00:00:00Z'), rate)).toEqual({ allowed: true });
  });

  it('refuses while the remaining daily calls are below the floor, without using a parse', async () => {
    const gate = createParseGate(new InMemoryCounterStore(), { ...limits, parsesPerDay: 1 });
    const now = at('2026-12-08T10:00:00Z');

    expect(await gate.request(now, { remainingMinute: 50, remainingDay: 999 })).toEqual({
      allowed: false,
      reason: PARSE_NOT_REQUESTED_FLOOR,
    });
    expect(await gate.request(now, { remainingMinute: 50, remainingDay: 1000 })).toEqual({
      allowed: true,
    });
  });

  it('does not stop a parse when OpenDota sent no daily figure', async () => {
    const gate = createParseGate(new InMemoryCounterStore(), limits);

    expect(await gate.request(at('2026-12-08T10:00:00Z'), null)).toEqual({ allowed: true });
    expect(
      await gate.request(at('2026-12-08T10:00:00Z'), { remainingMinute: null, remainingDay: null }),
    ).toEqual({ allowed: true });
  });
});

describe('createNewJobLimiter', () => {
  it('limits each client on its own and says when it may start again', async () => {
    const limiter = createNewJobLimiter(new InMemoryCounterStore(), {
      newJobsPerClient: 1,
      newJobsWindowSeconds: 3600,
    });
    const now = at('2026-12-08T10:48:00Z');

    expect(await limiter.take('ip:a', now)).toEqual({ allowed: true });
    expect(await limiter.take('ip:a', now)).toEqual({
      allowed: false,
      limit: 1,
      windowSeconds: 3600,
      retryAfterSeconds: 720,
    });
    expect(await limiter.take('ip:b', now)).toEqual({ allowed: true });
  });
});
