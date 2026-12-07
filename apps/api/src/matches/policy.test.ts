import { describe, expect, it } from 'vitest';
import { DEFAULT_PARSE_POLICY } from '../config/index.ts';
import { parseCheckDelaySeconds } from './policy.ts';

describe('parseCheckDelaySeconds', () => {
  it('doubles from the base delay and stops at the cap with the defaults', () => {
    const delays = Array.from({ length: 9 }, (_, check) =>
      parseCheckDelaySeconds(check, DEFAULT_PARSE_POLICY),
    );

    expect(delays).toEqual([10, 20, 40, 80, 160, 320, 640, 900, 900]);
  });

  it('never goes past the cap', () => {
    const policy = { ...DEFAULT_PARSE_POLICY, baseDelaySeconds: 100, maxDelaySeconds: 900 };

    expect([0, 1, 2, 3, 4, 50].map((check) => parseCheckDelaySeconds(check, policy))).toEqual([
      100, 200, 400, 800, 900, 900,
    ]);
  });

  it('uses the cap when the base is larger', () => {
    const policy = { ...DEFAULT_PARSE_POLICY, baseDelaySeconds: 600, maxDelaySeconds: 300 };

    expect(parseCheckDelaySeconds(0, policy)).toBe(300);
  });
});
