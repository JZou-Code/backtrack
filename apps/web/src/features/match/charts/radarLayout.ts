// A radar chart drawn in a fixed box that the page scales; the labels sit outside the outer ring.
export const RADAR_BOX = { width: 360, height: 300 } as const;
export const RADAR_RINGS = [25, 50, 75, 100] as const;
// Room for the axis labels around the outer ring.
const LABEL_GAP = 14;
const MARGIN = { x: 72, y: 34 } as const;

export interface RadarPoint {
  x: number;
  y: number;
}

export interface RadarLabel extends RadarPoint {
  anchor: 'start' | 'middle' | 'end';
  // Text baseline shift, so labels above the centre sit above their point.
  dy: number;
}

export interface RadarLayout {
  centre: RadarPoint;
  radius: number;
  // The end of each axis on the outer ring, first axis straight up, then clockwise.
  spokes: RadarPoint[];
  labels: RadarLabel[];
  // One closed outline per ring.
  rings: string[];
}

function at(centre: RadarPoint, radius: number, index: number, count: number): RadarPoint {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / count;
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    x: round(centre.x + radius * Math.cos(angle)),
    y: round(centre.y + radius * Math.sin(angle)),
  };
}

export function polygon(points: readonly RadarPoint[]): string {
  return points.map((p) => `${p.x},${p.y}`).join(' ');
}

export function radarLayout(count: number): RadarLayout {
  const centre = { x: RADAR_BOX.width / 2, y: RADAR_BOX.height / 2 };
  const radius = Math.min(RADAR_BOX.width / 2 - MARGIN.x, RADAR_BOX.height / 2 - MARGIN.y);
  const indexes = Array.from({ length: count }, (_, index) => index);
  const labels = indexes.map((index): RadarLabel => {
    const point = at(centre, radius + LABEL_GAP, index, count);
    const dx = point.x - centre.x;
    const dy = point.y - centre.y;
    return {
      ...point,
      anchor: Math.abs(dx) < 1 ? 'middle' : dx > 0 ? 'start' : 'end',
      dy: Math.abs(dx) < 1 ? (dy < 0 ? -2 : 10) : 4,
    };
  });
  return {
    centre,
    radius,
    spokes: indexes.map((index) => at(centre, radius, index, count)),
    labels,
    rings: RADAR_RINGS.map((ring) =>
      polygon(indexes.map((index) => at(centre, (radius * ring) / 100, index, count))),
    ),
  };
}

// Where a score of 0 to 100 on each axis sits.
export function scorePoints(scores: readonly number[]): RadarPoint[] {
  const { centre, radius } = radarLayout(scores.length);
  return scores.map((score, index) =>
    at(centre, (radius * Math.max(0, Math.min(100, score))) / 100, index, scores.length),
  );
}

// A rough text width in box units, for checking that labels stay inside the box.
export function labelWidth(text: string, fontSize = 12): number {
  return text.length * fontSize * 0.58;
}
