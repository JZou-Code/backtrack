import { isRadiantPlayer, type OpenDotaMatch, type OpenDotaPlayer } from '../opendota/index.ts';
import {
  applies,
  notApplicable,
  type Block,
  type LanePositions,
  type MapImage,
  type Ward,
  type WardMetrics,
} from './types.ts';

// The map images OpenDota's own site draws wards on (odota/web DotaMap.tsx), served by jsDelivr
// from a pinned commit of that repository. Positions are map cells, x from the left and y from the
// bottom, drawn with OpenDota's transform: x - 64 across and 127 - (y - 64) down, over 127 cells.
// Only patches whose image was checked against stored matches are listed: lane positions run on
// the image's lanes and the most sampled cells before the horn sit on the fountains
// (docs/metrics.md). A patch outside these ranges gets no map until it is checked.
const MAP_COMMIT = 'a076d88a9aa6ea2485c3758df24735c8be29aacc';
const MAP_BASE = `https://cdn.jsdelivr.net/gh/odota/web@${MAP_COMMIT}/public/assets/images/dota2/map/`;

interface MapRange {
  // Inclusive, as major.minor plus an optional letter.
  from: string;
  to: string;
  image: string;
  patch: string;
  // Seconds a ward stands, as the stored matches of the range show: the ward end entries that
  // are not kills sit at exactly these ages.
  lifetime: { observer: number; sentry: number };
}

export const MAP_RANGES: readonly MapRange[] = [
  {
    from: '7.40',
    to: '7.42a',
    image: 'detailed_740.jpg',
    patch: '7.40',
    lifetime: { observer: 360, sentry: 420 },
  },
];

// '7.41d' as [7, 41, 4]: the letter counts from a = 1, none = 0.
function patchKey(patch: string): [number, number, number] | null {
  const parts = /^(\d+)\.(\d+)([a-z]?)$/.exec(patch);
  if (parts === null) return null;
  const letter = parts[3] === undefined || parts[3] === '' ? 0 : parts[3].charCodeAt(0) - 96;
  return [Number(parts[1]), Number(parts[2]), letter];
}

function compare(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function mapRange(patchNumber: string | null): Block<MapRange> {
  if (patchNumber === null) return notApplicable("the match's patch is not known");
  const key = patchKey(patchNumber);
  if (key === null) return notApplicable(`patch ${patchNumber} is not a patch number`);
  const range = MAP_RANGES.find((r) => {
    const from = patchKey(r.from);
    const to = patchKey(r.to);
    return from !== null && to !== null && compare(key, from) >= 0 && compare(key, to) <= 0;
  });
  if (range === undefined) {
    return notApplicable(`no map image has been checked for patch ${patchNumber}`);
  }
  return applies(range);
}

export function mapImage(patchNumber: string | null): Block<MapImage> {
  const range = mapRange(patchNumber);
  if (!range.applies) return range;
  return applies({ url: `${MAP_BASE}${range.value.image}`, patch: range.value.patch });
}

// Every ward placed, with when it was gone, for the patches whose map and ward lifetimes were
// checked. A left entry with the same ehandle ends a ward. The parser names an attacker on every
// end, a timed-out ward included, so a ward that ended at its full lifetime ran out and one that
// ended sooner was destroyed. A ward with no end in the log is drawn for its lifetime, or to the
// end of the game when that comes first.
export function wardMetrics(match: OpenDotaMatch, patchNumber: string | null): Block<WardMetrics> {
  const range = mapRange(patchNumber);
  if (!range.applies) return range;
  const lifetime = range.value.lifetime;
  const wards: Ward[] = [];
  let logged = false;
  for (const player of match.players) {
    const side = isRadiantPlayer(player) ? 'radiant' : 'dire';
    for (const kind of ['observer', 'sentry'] as const) {
      const placed = kind === 'observer' ? player.obs_log : player.sen_log;
      const left = kind === 'observer' ? player.obs_left_log : player.sen_left_log;
      if (placed === null || placed === undefined) continue;
      logged = true;
      const ends = new Map<number, number>();
      for (const entry of left ?? []) {
        if (entry.ehandle === null || entry.ehandle === undefined) continue;
        ends.set(entry.ehandle, entry.time);
      }
      for (const entry of placed) {
        if (typeof entry.x !== 'number' || typeof entry.y !== 'number') continue;
        const end =
          entry.ehandle === null || entry.ehandle === undefined
            ? undefined
            : ends.get(entry.ehandle);
        const full = entry.time + lifetime[kind];
        wards.push({
          playerSlot: player.player_slot,
          side,
          kind,
          x: entry.x,
          y: entry.y,
          placed: entry.time,
          removed: end ?? Math.min(match.duration, full),
          ended:
            end !== undefined
              ? end - entry.time >= lifetime[kind]
                ? 'expired'
                : 'destroyed'
              : full >= match.duration
                ? 'game end'
                : 'not logged',
        });
      }
    }
  }
  if (!logged) return notApplicable('the parse holds no ward logs');
  wards.sort((a, b) => a.placed - b.placed || a.playerSlot - b.playerSlot);
  return applies({ wards });
}

// Where one player stood up to 10:00, one sample a second from before the horn (lane_pos).
export function lanePositions(player: OpenDotaPlayer): Block<LanePositions> {
  const positions = player.lane_pos;
  if (positions === null || positions === undefined) {
    return notApplicable('the parse holds no lane positions');
  }
  const cells = Object.entries(positions)
    .flatMap(([x, column]) =>
      Object.entries(column).map(([y, count]) => ({ x: Number(x), y: Number(y), count })),
    )
    .filter((cell) => Number.isFinite(cell.x) && Number.isFinite(cell.y) && cell.count > 0)
    .sort((a, b) => a.x - b.x || a.y - b.y);
  return applies({ cells, samples: cells.reduce((sum, cell) => sum + cell.count, 0) });
}
