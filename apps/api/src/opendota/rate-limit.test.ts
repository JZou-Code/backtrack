import { describe, expect, it } from 'vitest';
import { readRateLimit } from './rate-limit.ts';

describe('readRateLimit', () => {
  it('reads both counters', () => {
    const headers = new Headers({
      'x-rate-limit-remaining-minute': '59',
      'x-rate-limit-remaining-day': '2999',
    });

    expect(readRateLimit(headers)).toEqual({ remainingMinute: 59, remainingDay: 2999 });
  });

  it('reads zero', () => {
    const headers = new Headers({ 'x-rate-limit-remaining-minute': '0' });

    expect(readRateLimit(headers).remainingMinute).toBe(0);
  });

  it('gives null for a missing header', () => {
    expect(readRateLimit(new Headers())).toEqual({ remainingMinute: null, remainingDay: null });
  });

  it('gives null when there are no headers', () => {
    expect(readRateLimit(null)).toEqual({ remainingMinute: null, remainingDay: null });
  });

  it.each(['', 'many', '-1', '1.5'])('gives null for %j', (value) => {
    const headers = new Headers({ 'x-rate-limit-remaining-day': value });

    expect(readRateLimit(headers).remainingDay).toBeNull();
  });
});
