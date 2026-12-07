import { describe, expect, it } from 'vitest';
import { compact, linearScale, niceCeil, symmetricTicks, timeTicks, upwardTicks } from './scale.ts';

describe('linearScale', () => {
  it('maps a domain onto a range and back', () => {
    const scale = linearScale([0, 2700], [56, 956]);

    expect(scale.map(0)).toBe(56);
    expect(scale.map(1350)).toBe(506);
    expect(scale.invert(506)).toBe(1350);
  });

  it('maps onto a range that runs downwards, as a y axis does', () => {
    const scale = linearScale([-10000, 10000], [240, 0]);

    expect(scale.map(0)).toBe(120);
    expect(scale.map(10000)).toBe(0);
  });

  it('maps every value to the start of the range when the domain is one point', () => {
    expect(linearScale([5, 5], [0, 100]).map(9)).toBe(0);
  });
});

describe('ticks', () => {
  it('puts time ticks every 10 minutes up to the end', () => {
    expect(timeTicks(2666)).toEqual([0, 600, 1200, 1800, 2400]);
    expect(timeTicks(358)).toEqual([0]);
  });

  it.each([
    [0, 1],
    [7, 10],
    [140, 200],
    [2100, 2500],
    [9437, 10000],
    [14246, 20000],
    [42000, 50000],
  ])('rounds %d up to %d', (value, nice) => {
    expect(niceCeil(value)).toBe(nice);
  });

  it('gives ticks around zero in clean steps that reach the largest value either way', () => {
    expect(symmetricTicks([403, -9437, 14246])).toEqual([
      -15000, -10000, -5000, 0, 5000, 10000, 15000,
    ]);
    expect(symmetricTicks([0, 0], 1000)).toEqual([-1000, -500, 0, 500, 1000]);
    expect(symmetricTicks([2100])).toEqual([-3000, -2000, -1000, 0, 1000, 2000, 3000]);
  });

  it('gives ticks from zero up past the largest value in clean steps', () => {
    expect(upwardTicks([0, 16478, 9000])).toEqual([0, 5000, 10000, 15000, 20000]);
    expect(upwardTicks([37146])).toEqual([0, 10000, 20000, 30000, 40000]);
    expect(upwardTicks([0], 1000)).toEqual([0, 250, 500, 750, 1000]);
  });

  it('writes thousands compactly', () => {
    expect(compact(0)).toBe('0');
    expect(compact(750)).toBe('750');
    expect(compact(2500)).toBe('2.5K');
    expect(compact(-10000)).toBe('10K');
  });
});
