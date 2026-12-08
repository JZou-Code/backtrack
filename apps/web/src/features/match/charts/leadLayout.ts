import type { Side } from '@backtrack/shared';
import { laneCount, placeMarkers } from './markers.ts';
import { areaPath, linePath } from './paths.ts';
import { linearScale, symmetricTicks, timeTicks, type LinearScale } from './scale.ts';

export const LEAD_MARGIN = { left: 52, right: 14 } as const;
export const LANE_HEIGHT = 24;
export const TURN_BAND_HEIGHT = 40;
const TURN_BAND_Y = 18;
// Turning point markers closer than this are pushed apart, so their numbers stay readable.
export const TURN_MARK_GAP = 24;

// The x of each turning point marker, in time order, at least TURN_MARK_GAP apart and inside
// the plot. xs must be in order.
export function placeTurnMarks(xs: readonly number[], left: number, right: number): number[] {
  const placed: number[] = [];
  for (const x of xs) {
    const previous = placed.at(-1);
    placed.push(previous === undefined ? x : Math.max(x, previous + TURN_MARK_GAP));
  }
  // Pull back from the right edge, keeping the gaps.
  for (let i = placed.length - 1; i >= 0; i -= 1) {
    const limit = i === placed.length - 1 ? right : (placed[i + 1] ?? right) - TURN_MARK_GAP;
    placed[i] = Math.min(placed[i] ?? 0, limit);
  }
  return placed.map((x) => Math.max(left, x));
}
export const MAX_LANES = 3;
// Below this width the markers are smaller and may use a fourth lane, so they do not pile up.
export const NARROW_WIDTH = 640;
const NARROW_LANE_HEIGHT = 18;
const NARROW_MAX_LANES = 4;

export interface LeadEventInput {
  id: string;
  side: Side | null;
  time: number;
  radius: number;
}

export interface PlacedEvent {
  id: string;
  x: number;
  y: number;
}

export interface LeadLayout {
  width: number;
  height: number;
  x: LinearScale;
  y: LinearScale;
  timeTicks: number[];
  leadTicks: number[];
  plotTop: number;
  plotBottom: number;
  zeroY: number;
  area: string;
  line: string;
  // The band of event markers: Radiant's lanes above the centre line, Dire's below.
  stripTop: number;
  stripCentre: number;
  stripBottom: number;
  axisY: number;
  events: PlacedEvent[];
  // The centre line of the turning point markers above the plot. null without the band.
  bandY: number | null;
}

// A teamfight's marker grows with its deaths; other markers are one size. Smaller when narrow.
export function eventRadius(kind: string, deaths: number, narrow = false): number {
  if (narrow) return kind === 'teamfight' ? Math.min(8, Math.max(4, 3 + deaths * 0.6)) : 4.5;
  return kind === 'teamfight' ? Math.min(11, Math.max(5, 4 + deaths * 0.8)) : 6;
}

// Everything the lead chart draws, in pixels, for a given width. series[n] is the lead at n:00.
// markerBand: room above the plot for the review's turning point markers.
export function leadLayout(
  width: number,
  series: readonly number[],
  events: readonly LeadEventInput[],
  durationSeconds: number,
  markerBand = false,
): LeadLayout {
  const narrow = width < NARROW_WIDTH;
  const laneHeight = narrow ? NARROW_LANE_HEIGHT : LANE_HEIGHT;
  const maxLanes = narrow ? NARROW_MAX_LANES : MAX_LANES;
  const bandY = markerBand ? TURN_BAND_Y : null;
  const plotTop = markerBand ? TURN_BAND_HEIGHT : 10;
  const plotHeight = narrow ? 170 : 240;
  const plotBottom = plotTop + plotHeight;
  const start = Math.min(0, ...events.map((event) => event.time));
  const end = Math.max(durationSeconds, (series.length - 1) * 60, 60);
  const x = linearScale([start, end], [LEAD_MARGIN.left, width - LEAD_MARGIN.right]);
  const leadTicks = symmetricTicks(series, 1000);
  const reach = leadTicks[leadTicks.length - 1] ?? 1000;
  const y = linearScale([-reach, reach], [plotBottom, plotTop]);
  const zeroY = y.map(0);
  const points = series.map((value, minute) => ({ x: x.map(minute * 60), y: y.map(value) }));

  const placeSide = (side: Side) =>
    placeMarkers(
      events
        .filter((event) => event.side === side)
        .map((event) => ({ id: event.id, x: x.map(event.time), radius: event.radius })),
      maxLanes,
      narrow ? 2 : 3,
    );
  const radiant = placeSide('radiant');
  const dire = placeSide('dire');
  const stripTop = plotBottom + 18;
  const stripCentre = stripTop + Math.max(1, laneCount(radiant)) * laneHeight;
  const stripBottom = stripCentre + Math.max(1, laneCount(dire)) * laneHeight;
  const placed: PlacedEvent[] = [
    ...radiant.map((m) => ({ id: m.id, x: m.x, y: stripCentre - (m.lane + 0.5) * laneHeight })),
    ...dire.map((m) => ({ id: m.id, x: m.x, y: stripCentre + (m.lane + 0.5) * laneHeight })),
    ...events
      .filter((event) => event.side === null)
      .map((event) => ({ id: event.id, x: x.map(event.time), y: stripCentre })),
  ];
  const axisY = stripBottom + 8;

  return {
    width,
    height: axisY + 26,
    x,
    y,
    timeTicks: timeTicks(end),
    leadTicks,
    plotTop,
    plotBottom,
    zeroY,
    area: areaPath(points, zeroY),
    line: linePath(points),
    stripTop,
    stripCentre,
    stripBottom,
    axisY,
    events: placed,
    bandY,
  };
}

// The minute nearest a pixel position, kept inside the series.
export function minuteAt(x: LinearScale, position: number, length: number): number {
  return Math.max(0, Math.min(length - 1, Math.round(x.invert(position) / 60)));
}
