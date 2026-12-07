import { describe, expect, it } from 'vitest';
import { clampBox, laneCount, placeMarkers } from './markers.ts';

describe('placeMarkers', () => {
  it('keeps markers that do not touch in the first lane', () => {
    const placed = placeMarkers(
      [
        { id: 'b', x: 50, radius: 5 },
        { id: 'a', x: 10, radius: 5 },
      ],
      2,
    );

    expect(placed).toEqual([
      { id: 'a', x: 10, lane: 0 },
      { id: 'b', x: 50, lane: 0 },
    ]);
    expect(laneCount(placed)).toBe(1);
  });

  it('moves a marker that would touch the one before it to the next lane', () => {
    const placed = placeMarkers(
      [
        { id: 'a', x: 10, radius: 8 },
        { id: 'b', x: 20, radius: 8 },
        { id: 'c', x: 30, radius: 4 },
      ],
      3,
    );

    expect(placed.map((m) => m.lane)).toEqual([0, 1, 0]);
  });

  it('reuses the lane that ends first when every lane is taken', () => {
    const placed = placeMarkers(
      [
        { id: 'a', x: 10, radius: 10 },
        { id: 'b', x: 12, radius: 3 },
        { id: 'c', x: 14, radius: 3 },
      ],
      2,
    );

    expect(placed.map((m) => m.lane)).toEqual([0, 1, 1]);
    expect(laneCount(placed)).toBe(2);
  });
});

describe('clampBox', () => {
  it('centres a box on x and keeps it inside the limit', () => {
    expect(clampBox(500, 200, 1000)).toBe(400);
    expect(clampBox(20, 200, 1000)).toBe(0);
    expect(clampBox(990, 200, 1000)).toBe(800);
  });
});
