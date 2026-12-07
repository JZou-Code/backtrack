export interface MarkerInput {
  id: string;
  x: number;
  // Half the marker's width.
  radius: number;
}

export interface PlacedMarker {
  id: string;
  x: number;
  // 0 is the lane nearest the middle of the chart.
  lane: number;
}

// Puts each marker, in order of x, in the first lane where it does not touch the marker before
// it. When every lane is taken it goes in the lane whose last marker ends first.
export function placeMarkers(
  markers: readonly MarkerInput[],
  maxLanes: number,
  gap = 2,
): PlacedMarker[] {
  const laneEnds: number[] = [];
  const placed: PlacedMarker[] = [];
  for (const marker of [...markers].sort((a, b) => a.x - b.x || a.id.localeCompare(b.id))) {
    const left = marker.x - marker.radius;
    let lane = laneEnds.findIndex((end) => end + gap <= left);
    if (lane === -1) {
      if (laneEnds.length < maxLanes) lane = laneEnds.length;
      else lane = laneEnds.indexOf(Math.min(...laneEnds));
    }
    laneEnds[lane] = marker.x + marker.radius;
    placed.push({ id: marker.id, x: marker.x, lane });
  }
  return placed;
}

export function laneCount(placed: readonly PlacedMarker[]): number {
  return placed.reduce((most, marker) => Math.max(most, marker.lane + 1), 0);
}

// The left edge for a box of the given width centred on x, kept inside 0 to limit.
export function clampBox(x: number, width: number, limit: number): number {
  return Math.max(0, Math.min(limit - width, x - width / 2));
}
