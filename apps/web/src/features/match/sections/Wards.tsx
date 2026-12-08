import type { MapImage, MatchMetrics, Side, Ward } from '@backtrack/shared';
import { useState, type ReactElement, type ReactNode } from 'react';
import { HelpHeading } from '../../../components/index.ts';
import { clock } from '../format.ts';
import { sideName } from '../model/index.ts';

// The map's cells as OpenDota draws them (odota/web utility.tsx gameCoordToUV): x - 64 across and
// 127 - (y - 64) down, over a square of 127 cells that the image fills.
export const MAP_CELLS = 127;

export function mapPoint(x: number, y: number): { u: number; v: number } {
  return { u: x - 64, v: MAP_CELLS - (y - 64) };
}

// The map image with an SVG drawn over it in cell units.
export function MapFrame({
  map,
  label,
  children,
  className,
}: {
  map: MapImage;
  label: string;
  children: ReactNode;
  className?: string;
}): ReactElement {
  const [failed, setFailed] = useState(false);
  return (
    <div className={className === undefined ? 'map-frame' : `map-frame ${className}`}>
      {failed ? (
        <p className="map-missing">The map image could not be loaded.</p>
      ) : (
        <img
          src={map.url}
          alt=""
          className="map-image"
          width={900}
          height={900}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      )}
      <svg
        className="map-marks"
        viewBox={`0 0 ${MAP_CELLS} ${MAP_CELLS}`}
        role="img"
        aria-label={label}
      >
        {children}
      </svg>
    </div>
  );
}

export interface Phase {
  id: string;
  label: string;
  from: number;
  to: number;
}

// Ten-minute phases from the horn, the last to the end, and the whole game.
export function wardPhases(durationSeconds: number): Phase[] {
  const phases: Phase[] = [];
  for (let start = 0; start < durationSeconds; start += 600) {
    const end = start + 600 >= durationSeconds ? durationSeconds : start + 600;
    phases.push({
      id: `p${start}`,
      label: `${clock(start)} to ${end === durationSeconds ? 'the end' : clock(end)}`,
      from: start === 0 ? -Infinity : start,
      to: end === durationSeconds ? Infinity : end,
    });
  }
  phases.push({ id: 'all', label: 'Whole game', from: -Infinity, to: Infinity });
  return phases;
}

// A ward shows in a phase when it stood for any part of it.
export function wardsIn(wards: readonly Ward[], phase: Phase): Ward[] {
  return wards.filter((ward) => ward.placed < phase.to && ward.removed > phase.from);
}

const ENDED: Record<Ward['ended'], string> = {
  destroyed: 'destroyed',
  expired: 'ran out',
  'game end': 'stood to the end',
  'not logged': 'end not in the log',
};

function wardText(ward: Ward, heroName: string): string {
  const kind = ward.kind === 'observer' ? 'Observer' : 'Sentry';
  const end =
    ward.ended === 'not logged' || ward.ended === 'game end' ? '' : ` at ${clock(ward.removed)}`;
  return `${kind} ward of ${heroName}, ${sideName(ward.side)}: placed ${clock(ward.placed)}, ${ENDED[ward.ended]}${end}`;
}

// Observers are filled circles and sentries hollow diamonds, so the two differ without colour.
function WardMark({ ward, title }: { ward: Ward; title: string }): ReactElement {
  const { u, v } = mapPoint(ward.x, ward.y);
  return (
    <g transform={`translate(${u} ${v})`} className={`ward ward-${ward.side} ward-${ward.kind}`}>
      <title>{title}</title>
      {ward.kind === 'observer' ? <circle r={1.5} /> : <path d="M0 -1.9 L1.9 0 L0 1.9 L-1.9 0 Z" />}
    </g>
  );
}

function counts(wards: readonly Ward[], side: Side): string {
  const of = (kind: Ward['kind']) => wards.filter((w) => w.side === side && w.kind === kind).length;
  const o = of('observer');
  const s = of('sentry');
  return `${o} ${o === 1 ? 'observer' : 'observers'}, ${s} ${s === 1 ? 'sentry' : 'sentries'}`;
}

export function Wards({ metrics }: { metrics: MatchMetrics }): ReactElement {
  const phases = wardPhases(metrics.durationSeconds);
  const [phaseId, setPhaseId] = useState(phases[0]?.id ?? 'all');
  const block = metrics.wards;
  const map = metrics.map;
  if (!block.applies || !map.applies) {
    return (
      <section className="section wards" aria-labelledby="wards-heading">
        <h2 id="wards-heading">Wards</h2>
        <p className="reason">
          Not available: {block.applies ? (map.applies ? '' : map.reason) : block.reason}.
        </p>
      </section>
    );
  }
  const phase = phases.find((p) => p.id === phaseId) ?? phases[0];
  const shown = phase === undefined ? [] : wardsIn(block.value.wards, phase);
  const heroOf = (slot: number) =>
    metrics.players.find((p) => p.playerSlot === slot)?.heroName ?? `slot ${slot}`;
  return (
    <section className="section wards" aria-labelledby="wards-heading">
      <HelpHeading
        level={2}
        id="wards-heading"
        title="Wards"
        label="About the ward map"
        help={`Every observer and sentry ward that stood during the chosen phase, drawn on OpenDota's map of patch ${map.value.patch}, the map this match's patch uses. A ward ran out when it lasted its full time; destroyed means it ended sooner. Positions are the game's map cells, so a ward can sit slightly off a cliff edge.`}
      />
      <div className="wards-body">
        <MapFrame
          map={map.value}
          label={`Wards standing from ${phase?.label ?? ''}: Radiant ${counts(shown, 'radiant')}; Dire ${counts(shown, 'dire')}`}
          className="wards-map"
        >
          {shown.map((ward) => (
            <WardMark
              key={`${ward.playerSlot}-${ward.kind}-${ward.placed}-${ward.x}-${ward.y}`}
              ward={ward}
              title={wardText(ward, heroOf(ward.playerSlot))}
            />
          ))}
        </MapFrame>
        <div className="wards-side">
          <fieldset className="toggle wards-phases">
            <legend>Wards standing in</legend>
            {phases.map((p) => (
              <label key={p.id}>
                <input
                  type="radio"
                  name="ward-phase"
                  value={p.id}
                  checked={p.id === phase?.id}
                  onChange={() => setPhaseId(p.id)}
                />
                <span>{p.label}</span>
              </label>
            ))}
          </fieldset>
          <ul className="wards-legend" aria-label="Legend">
            {(['radiant', 'dire'] as const).map((side) =>
              (['observer', 'sentry'] as const).map((kind) => (
                <li key={`${side}-${kind}`}>
                  <svg width="14" height="14" viewBox="-2.5 -2.5 5 5" aria-hidden="true">
                    <g className={`ward ward-${side} ward-${kind}`}>
                      {kind === 'observer' ? (
                        <circle r={1.5} />
                      ) : (
                        <path d="M0 -1.9 L1.9 0 L0 1.9 L-1.9 0 Z" />
                      )}
                    </g>
                  </svg>
                  {sideName(side)} {kind}
                </li>
              )),
            )}
          </ul>
          <p className="wards-counts">
            Radiant: {counts(shown, 'radiant')}. Dire: {counts(shown, 'dire')}.
          </p>
        </div>
      </div>
      <div className="visually-hidden">
        <table>
          <caption>Wards standing from {phase?.label}</caption>
          <tbody>
            {shown.map((ward) => (
              <tr key={`${ward.playerSlot}-${ward.kind}-${ward.placed}-${ward.x}-${ward.y}`}>
                <td>{wardText(ward, heroOf(ward.playerSlot))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
