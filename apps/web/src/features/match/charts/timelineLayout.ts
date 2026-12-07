import { laneCount, placeMarkers } from './markers.ts';
import { linePath } from './paths.ts';
import { linearScale, timeTicks, upwardTicks, type LinearScale } from './scale.ts';

export const TIMELINE_MARGIN = { left: 64, right: 14 } as const;
export const ITEM_WIDTH = 33;
export const ITEM_LANE_HEIGHT = 46;

export interface TimelineItemInput {
  key: string;
  time: number;
}

export interface TimelineLayout {
  width: number;
  height: number;
  x: LinearScale;
  y: LinearScale;
  timeTicks: number[];
  valueTicks: number[];
  // Item icons: left edge and top of each, in pixels.
  items: { key: string; left: number; top: number; time: number }[];
  itemsHeight: number;
  deathsY: number;
  bandsY: number;
  curveTop: number;
  curveBottom: number;
  axisY: number;
  lines: string[];
}

// The player panel's shared time axis: item icons, deaths, death counts per band, and the
// curves, all on one x scale. curves[n][m] is curve n's value at m:00.
export function timelineLayout(
  width: number,
  durationSeconds: number,
  items: readonly TimelineItemInput[],
  deathTimes: readonly number[],
  curves: readonly (readonly number[])[],
): TimelineLayout {
  const start = Math.min(0, ...items.map((item) => item.time), ...deathTimes);
  const end = Math.max(durationSeconds, 60);
  const x = linearScale([start, end], [TIMELINE_MARGIN.left, width - TIMELINE_MARGIN.right]);
  const placed = placeMarkers(
    items.map((item) => ({ id: item.key, x: x.map(item.time), radius: ITEM_WIDTH / 2 })),
    3,
    3,
  );
  const times = new Map(items.map((item) => [item.key, item.time]));
  const itemsHeight = Math.max(1, laneCount(placed)) * ITEM_LANE_HEIGHT;
  const deathsY = itemsHeight + 22;
  const bandsY = deathsY + 26;
  const curveTop = bandsY + 26;
  const curveBottom = curveTop + (width < 640 ? 150 : 190);
  const valueTicks = upwardTicks(curves.flat(), 1000);
  const y = linearScale([0, valueTicks[valueTicks.length - 1] ?? 1000], [curveBottom, curveTop]);
  return {
    width,
    height: curveBottom + 30,
    x,
    y,
    timeTicks: timeTicks(end),
    valueTicks,
    items: placed.map((p) => ({
      key: p.id,
      left: p.x - ITEM_WIDTH / 2,
      top: p.lane * ITEM_LANE_HEIGHT,
      time: times.get(p.id) ?? 0,
    })),
    itemsHeight,
    deathsY,
    bandsY,
    curveTop,
    curveBottom,
    axisY: curveBottom,
    lines: curves.map((curve) =>
      linePath(curve.map((value, minute) => ({ x: x.map(minute * 60), y: y.map(value) }))),
    ),
  };
}
