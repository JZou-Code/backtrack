import { describe, expect, it } from 'vitest';
import { clock, minute, number, percent, playedOn, sentence, signed } from './format.ts';

describe('format', () => {
  it.each([
    [0, '0:00'],
    [600, '10:00'],
    [2666, '44:26'],
    [-22, '-0:22'],
  ])('writes %i seconds as %s', (seconds, text) => {
    expect(clock(seconds)).toBe(text);
  });

  it('writes numbers with thousands separators and a sign when asked', () => {
    expect(number(14246)).toBe('14,246');
    expect(number(-9437)).toBe('-9,437');
    expect(signed(500)).toBe('+500');
    expect(signed(-500)).toBe('-500');
    expect(signed(0)).toBe('0');
  });

  it('writes minutes and percentages', () => {
    expect(minute(10)).toBe('10:00');
    expect(percent(0.756)).toBe('76%');
    expect(percent(null)).toBe('unknown');
  });

  it('writes a sentence-case label and the day a match was played, in UTC', () => {
    expect(sentence('ranked all pick')).toBe('Ranked all pick');
    expect(playedOn('2026-06-17T23:20:14.000Z')).toBe('17 June 2026');
  });
});
