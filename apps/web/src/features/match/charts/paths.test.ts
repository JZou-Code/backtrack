import { describe, expect, it } from 'vitest';
import { areaPath, linePath } from './paths.ts';

describe('paths', () => {
  it('draws a line through the points', () => {
    expect(
      linePath([
        { x: 0, y: 10 },
        { x: 5.55, y: 2.04 },
      ]),
    ).toBe('M0 10 L5.6 2');
  });

  it('closes an area against the baseline', () => {
    expect(
      areaPath(
        [
          { x: 0, y: 10 },
          { x: 10, y: 30 },
        ],
        20,
      ),
    ).toBe('M0 20 L0 10 L10 30 L10 20 Z');
    expect(areaPath([], 20)).toBe('');
  });
});
