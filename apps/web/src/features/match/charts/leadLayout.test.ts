import { describe, expect, it } from 'vitest';
import { eventRadius, LANE_HEIGHT, LEAD_MARGIN, leadLayout, minuteAt } from './leadLayout.ts';

const series = [0, 500, -1500, 3000, 9000];

describe('leadLayout', () => {
  it('fits the time axis to the width and the lead around zero', () => {
    const layout = leadLayout(1000, series, [], 240);

    expect(layout.x.map(0)).toBe(LEAD_MARGIN.left);
    expect(layout.x.map(240)).toBe(1000 - LEAD_MARGIN.right);
    expect(layout.leadTicks).toEqual([-10000, -5000, 0, 5000, 10000]);
    expect(layout.zeroY).toBe((layout.plotTop + layout.plotBottom) / 2);
    expect(layout.timeTicks).toEqual([0]);
    expect(layout.line.startsWith(`M${LEAD_MARGIN.left} ${layout.zeroY}`)).toBe(true);
  });

  it('starts the time axis before the horn when an event does', () => {
    const layout = leadLayout(
      1000,
      series,
      [{ id: 'fb', side: 'radiant', time: -22, radius: 6 }],
      240,
    );

    expect(layout.x.domain).toEqual([-22, 240]);
  });

  it('uses shorter lanes, and up to four, on a narrow chart', () => {
    const events = [0, 1, 2, 3].map((i) => ({
      id: `e${i}`,
      side: 'radiant' as const,
      time: 60 + i,
      radius: 4,
    }));
    const layout = leadLayout(390, series, events, 240);

    expect(new Set(layout.events.map((event) => event.y)).size).toBe(4);
    expect(layout.stripCentre - layout.stripTop).toBe(4 * 18);
  });

  it('is shorter on a narrow screen', () => {
    expect(leadLayout(390, series, [], 240).plotBottom).toBeLessThan(
      leadLayout(1000, series, [], 240).plotBottom,
    );
  });

  it('puts Radiant events above the centre line, Dire below, and even fights on it', () => {
    const layout = leadLayout(
      1000,
      series,
      [
        { id: 'r', side: 'radiant', time: 60, radius: 6 },
        { id: 'd', side: 'dire', time: 60, radius: 6 },
        { id: 'e', side: null, time: 120, radius: 6 },
      ],
      240,
    );
    const at = (id: string) => layout.events.find((event) => event.id === id);

    expect(at('r')?.y).toBe(layout.stripCentre - LANE_HEIGHT / 2);
    expect(at('d')?.y).toBe(layout.stripCentre + LANE_HEIGHT / 2);
    expect(at('e')?.y).toBe(layout.stripCentre);
  });

  it('moves events that would touch into a second lane and makes room for it', () => {
    const one = leadLayout(1000, series, [{ id: 'a', side: 'radiant', time: 60, radius: 10 }], 240);
    const two = leadLayout(
      1000,
      series,
      [
        { id: 'a', side: 'radiant', time: 60, radius: 10 },
        { id: 'b', side: 'radiant', time: 62, radius: 10 },
      ],
      240,
    );

    expect(two.events.map((event) => event.y)).toEqual([
      two.stripCentre - LANE_HEIGHT / 2,
      two.stripCentre - (3 * LANE_HEIGHT) / 2,
    ]);
    expect(two.stripCentre - two.stripTop).toBe(2 * LANE_HEIGHT);
    expect(two.height - one.height).toBe(LANE_HEIGHT);
  });
});

describe('eventRadius', () => {
  it('draws smaller markers on a narrow chart', () => {
    expect(eventRadius('teamfight', 10, true)).toBe(8);
    expect(eventRadius('teamfight', 1, true)).toBe(4);
    expect(eventRadius('tower', 0, true)).toBe(4.5);
  });

  it('grows a teamfight with its deaths, within limits', () => {
    expect(eventRadius('teamfight', 1)).toBe(5);
    expect(eventRadius('teamfight', 5)).toBe(8);
    expect(eventRadius('teamfight', 12)).toBe(11);
    expect(eventRadius('tower', 0)).toBe(6);
  });
});

describe('minuteAt', () => {
  it('finds the nearest minute and stays inside the series', () => {
    const { x } = leadLayout(1000, series, [], 240);

    expect(minuteAt(x, x.map(130), series.length)).toBe(2);
    expect(minuteAt(x, 0, series.length)).toBe(0);
    expect(minuteAt(x, 5000, series.length)).toBe(4);
  });
});
