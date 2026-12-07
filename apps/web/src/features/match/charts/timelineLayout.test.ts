import { describe, expect, it } from 'vitest';
import { ITEM_LANE_HEIGHT, ITEM_WIDTH, TIMELINE_MARGIN, timelineLayout } from './timelineLayout.ts';

describe('timelineLayout', () => {
  it('puts items, deaths and curves on one time axis', () => {
    const layout = timelineLayout(
      800,
      1800,
      [{ key: 'blink', time: 900 }],
      [300],
      [[0, 400, 1100]],
    );

    expect(layout.x.map(0)).toBe(TIMELINE_MARGIN.left);
    expect(layout.x.map(1800)).toBe(800 - TIMELINE_MARGIN.right);
    expect(layout.items).toEqual([
      { key: 'blink', left: layout.x.map(900) - ITEM_WIDTH / 2, top: 0, time: 900 },
    ]);
    expect(layout.deathsY).toBeGreaterThan(layout.itemsHeight);
    expect(layout.curveTop).toBeGreaterThan(layout.bandsY);
    expect(layout.valueTicks).toEqual([0, 500, 1000, 1500]);
    expect(layout.lines[0]?.startsWith(`M${TIMELINE_MARGIN.left} ${layout.curveBottom}`)).toBe(
      true,
    );
  });

  it('starts before the horn when an item was bought then', () => {
    const layout = timelineLayout(800, 1800, [{ key: 'tango', time: -89 }], [], []);

    expect(layout.x.domain).toEqual([-89, 1800]);
  });

  it('moves items bought close together into lanes below each other', () => {
    const layout = timelineLayout(
      800,
      1800,
      [
        { key: 'a', time: 900 },
        { key: 'b', time: 910 },
      ],
      [],
      [],
    );

    expect(layout.items.map((item) => item.top)).toEqual([0, ITEM_LANE_HEIGHT]);
    expect(layout.itemsHeight).toBe(2 * ITEM_LANE_HEIGHT);
  });
});
