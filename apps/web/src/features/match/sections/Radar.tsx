import { HelpHeading } from '../../../components/index.ts';
import type { MatchMetrics, RadarAxis, RadarMetrics, RadarPlayer, Side } from '@backtrack/shared';
import { useId, useState, type ReactElement } from 'react';
import { polygon, RADAR_BOX, radarLayout, scorePoints } from '../charts/index.ts';
import { AXIS_LABELS, AXIS_SOURCES, pickPlayer, rawText, sideName } from '../model/index.ts';

function Picker({
  radar,
  side,
  value,
  onChange,
}: {
  radar: RadarMetrics;
  side: Side;
  value: number;
  onChange: (slot: number) => void;
}): ReactElement {
  const id = useId();
  return (
    <div className={`radar-picker radar-picker-${side}`}>
      <label htmlFor={id}>{sideName(side)}</label>
      <select id={id} value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {radar.players
          .filter((player) => player.side === side)
          .map((player) => (
            <option key={player.playerSlot} value={player.playerSlot}>
              {player.heroName}
            </option>
          ))}
      </select>
    </div>
  );
}

function Chart({
  axes,
  players,
  focus,
  onFocus,
}: {
  axes: readonly RadarAxis[];
  players: readonly RadarPlayer[];
  focus: RadarAxis | null;
  onFocus: (axis: RadarAxis | null) => void;
}): ReactElement {
  const layout = radarLayout(axes.length);
  return (
    <svg
      className="radar-chart"
      viewBox={`0 0 ${RADAR_BOX.width} ${RADAR_BOX.height}`}
      role="img"
      aria-label="Radar chart of the two chosen heroes; the table beside it holds the same values"
    >
      {layout.rings.map((ring, index) => (
        <polygon key={index} points={ring} className="radar-ring" />
      ))}
      {layout.spokes.map((spoke, index) => (
        <line
          key={index}
          x1={layout.centre.x}
          y1={layout.centre.y}
          x2={spoke.x}
          y2={spoke.y}
          className={axes[index] === focus ? 'radar-spoke radar-spoke-focus' : 'radar-spoke'}
        />
      ))}
      {players.map((player) => {
        const points = scorePoints(axes.map((axis) => player.values[axis]?.score ?? 0));
        return (
          <g key={player.side} className={`radar-shape radar-${player.side}`}>
            <polygon points={polygon(points)} />
            {points.map((point, index) => (
              <circle key={index} cx={point.x} cy={point.y} r={axes[index] === focus ? 4 : 2.5} />
            ))}
          </g>
        );
      })}
      {layout.labels.map((label, index) => {
        const axis = axes[index];
        if (axis === undefined) return null;
        return (
          <text
            key={axis}
            x={label.x}
            y={label.y}
            dy={label.dy}
            textAnchor={label.anchor}
            className={axis === focus ? 'radar-label radar-label-focus' : 'radar-label'}
            onMouseEnter={() => onFocus(axis)}
            onMouseLeave={() => onFocus(null)}
          >
            {AXIS_LABELS[axis]}
          </text>
        );
      })}
    </svg>
  );
}

// preferred: a player shown on its side until the reader picks another, such as the hero chosen
// in the review.
export function Radar({
  metrics,
  preferred = null,
}: {
  metrics: MatchMetrics;
  preferred?: number | null;
}): ReactElement {
  const [chosen, setChosen] = useState<Record<Side, number | null>>({ radiant: null, dire: null });
  const [focus, setFocus] = useState<RadarAxis | null>(null);
  const block = metrics.radar;
  if (!block.applies) {
    return (
      <section className="section" aria-labelledby="radar-heading">
        <h2 id="radar-heading">Hero against hero</h2>
        <p className="reason">Not available: {block.reason}.</p>
      </section>
    );
  }
  const radar = block.value;
  const preferredOn = (side: Side) =>
    radar.players.some((p) => p.playerSlot === preferred && p.side === side) ? preferred : null;
  const radiant = pickPlayer(radar, 'radiant', chosen.radiant ?? preferredOn('radiant'));
  const dire = pickPlayer(radar, 'dire', chosen.dire ?? preferredOn('dire'));
  const shown = [radiant, dire].filter((player): player is RadarPlayer => player !== null);
  return (
    <section className="section" aria-labelledby="radar-heading">
      <HelpHeading
        level={2}
        id="radar-heading"
        title="Hero against hero"
        label="About these scores"
        help="Scores are 0 to 100 against the best of the ten players in this match, not against other games."
      />
      <div className="radar">
        <div className="radar-figure">
          <div className="radar-pickers">
            {radiant === null ? null : (
              <Picker
                radar={radar}
                side="radiant"
                value={radiant.playerSlot}
                onChange={(slot) => setChosen((now) => ({ ...now, radiant: slot }))}
              />
            )}
            {dire === null ? null : (
              <Picker
                radar={radar}
                side="dire"
                value={dire.playerSlot}
                onChange={(slot) => setChosen((now) => ({ ...now, dire: slot }))}
              />
            )}
          </div>
          <Chart axes={radar.axes} players={shown} focus={focus} onFocus={setFocus} />
        </div>
        <table className="radar-table">
          <caption className="visually-hidden">
            Scores and the values they come from, for the two chosen heroes
          </caption>
          <thead>
            <tr>
              <th scope="col">Axis</th>
              {shown.map((player) => (
                <th key={player.side} scope="col" className={`radar-col-${player.side}`}>
                  {player.heroName}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {radar.axes.map((axis) => (
              <tr
                key={axis}
                data-evidence={`radar-${axis}`}
                tabIndex={0}
                className={axis === focus ? 'radar-row-focus' : undefined}
                onMouseEnter={() => setFocus(axis)}
                onMouseLeave={() => setFocus(null)}
                onFocus={() => setFocus(axis)}
                onBlur={() => setFocus(null)}
              >
                <th scope="row">
                  {AXIS_LABELS[axis]}
                  <span className="radar-source">{AXIS_SOURCES[axis]}</span>
                </th>
                {shown.map((player) => (
                  <td key={player.side}>
                    <span className="radar-score">{player.values[axis]?.score ?? 0}</span>
                    <span className="radar-raw">{rawText(axis, player)}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {radar.missing.length === 0 ? null : (
        <p className="section-note">
          Left out: {radar.missing.map((m) => `${AXIS_LABELS[m.axis]}, as ${m.reason}`).join('; ')}.
        </p>
      )}
    </section>
  );
}
