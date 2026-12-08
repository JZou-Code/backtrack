import { describe, expect, it } from 'vitest';
import { InMemoryCounterStore } from './counters.ts';
import { createModelRunLimiter } from './limits.ts';

const NOW = new Date('2026-12-08T10:30:00Z');
const LIMITS = { runsPerClient: 2, runsWindowSeconds: 3600, runsPerDay: 3, dailyBudgetCents: 50 };

describe('createModelRunLimiter', () => {
  it('counts runs per client per window and across clients per day', async () => {
    const limiter = createModelRunLimiter(new InMemoryCounterStore(), LIMITS);

    expect(await limiter.take('a', NOW, 10)).toEqual({ allowed: true });
    expect(await limiter.take('a', NOW, 10)).toEqual({ allowed: true });
    expect(await limiter.take('a', NOW, 10)).toMatchObject({
      allowed: false,
      retryAt: new Date('2026-12-08T11:00:00Z'),
    });
    expect(await limiter.take('b', NOW, 10)).toEqual({ allowed: true });
    expect(await limiter.take('c', NOW, 10)).toMatchObject({
      allowed: false,
      message: "today's 3 model runs are used up",
    });
  });

  it('reserves the estimate and settles it to the real cost', async () => {
    const limiter = createModelRunLimiter(new InMemoryCounterStore(), {
      ...LIMITS,
      runsPerClient: 10,
      runsPerDay: 10,
    });

    expect(await limiter.take('a', NOW, 30)).toEqual({ allowed: true });
    expect(await limiter.take('a', NOW, 30)).toMatchObject({
      allowed: false,
      message: "today's model budget is used up",
    });
    await limiter.settle(NOW, 30, 5);
    expect(await limiter.take('a', NOW, 30)).toEqual({ allowed: true });
  });
});
