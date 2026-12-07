export interface Point {
  x: number;
  y: number;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export function linePath(points: readonly Point[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${round(p.x)} ${round(p.y)}`).join(' ');
}

// The area between the points and a horizontal baseline.
export function areaPath(points: readonly Point[], baseline: number): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) return '';
  return `M${round(first.x)} ${round(baseline)} ${points
    .map((p) => `L${round(p.x)} ${round(p.y)}`)
    .join(' ')} L${round(last.x)} ${round(baseline)} Z`;
}
