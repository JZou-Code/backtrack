import type { MatchMetrics, Side } from '@backtrack/shared';
import { useId, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  compact,
  eventRadius,
  LEAD_MARGIN,
  leadLayout,
  minuteAt,
  NARROW_WIDTH,
  placeTurnMarks,
  TimeAxis,
  Tooltip,
  useWidth,
} from '../charts/index.ts';
import { clock, minute, number } from '../format.ts';
import { chartEvents, keyMoments, type ChartEvent } from '../model/index.ts';

type Measure = 'networth' | 'xp';

const NO_SERIES: readonly number[] = [];

const MEASURE_NAMES: Record<Measure, string> = { networth: 'net worth', xp: 'experience' };

function leadText(value: number, measure: Measure): string {
  if (value === 0) return 'Even';
  return `${value > 0 ? 'Radiant' : 'Dire'} ahead by ${number(Math.abs(value))} ${MEASURE_NAMES[measure]}`;
}

function EventShape({ event, r }: { event: ChartEvent; r: number }): ReactElement {
  const fill = event.side === null ? 'shape-even' : `shape-${event.side}`;
  switch (event.kind) {
    case 'teamfight':
      return <circle r={r} className={`shape ${fill}`} />;
    case 'tower':
      return (
        <rect
          x={-r + 1}
          y={-r + 1}
          width={2 * r - 2}
          height={2 * r - 2}
          className={`shape ${fill}`}
        />
      );
    case 'roshan':
      return (
        <path
          d={`M0 ${-r - 1} L${r + 1} 0 L0 ${r + 1} L${-r - 1} 0 Z`}
          className={`shape ${fill}`}
        />
      );
    case 'first_blood':
      return <circle r={r - 1} className={`shape shape-ring ${fill}`} />;
  }
}

export function LegendShape({ kind }: { kind: ChartEvent['kind'] }): ReactElement {
  return (
    <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true" className="legend-shape">
      <EventShape
        event={{ id: kind, kind, side: null, time: 0, deaths: 0, title: '', facts: [], token: '' }}
        r={6}
      />
    </svg>
  );
}

type Hover = { kind: 'minute'; minute: number } | { kind: 'event'; id: string } | null;

// A turning point of the review, as the chart marks it: numbered from 1, over a span in seconds.
export interface TurnMark {
  number: number;
  // The time the marker stands at, in seconds.
  at: number;
  // The span shaded while it is in focus.
  from: number;
  to: number;
  favoured: Side | null;
  title: string;
}

// What the review asks the chart to show: its turning points, the one in focus, and a range of
// the lead series a chip jumped to.
export interface ChartReview {
  marks: readonly TurnMark[];
  active: number | null;
  // Pointer and keyboard focus are kept apart, so a pointer leaving does not clear a focus.
  onActive: (index: number | null, by: 'pointer' | 'focus') => void;
  // Called when a marker is pressed, to bring its card into view.
  onOpen: (index: number) => void;
  range: { fromMinute: number; toMinute: number; series: 'net_worth' | 'xp' } | null;
  // Changes with each jump, so a jump to an experience range switches the chart to it.
  rangeKey: number;
}

export interface GameChartProps {
  metrics: MatchMetrics;
  durationSeconds: number;
  highlight: number | null;
  review?: ChartReview | null;
}

export function GameChart({
  metrics,
  durationSeconds,
  highlight,
  review = null,
}: GameChartProps): ReactElement {
  const [measure, setMeasure] = useState<Measure>('networth');
  const rangeSeries = review?.range?.series ?? null;
  const rangeKey = review?.rangeKey ?? 0;
  // A jump to a range of the other lead switches the chart to it, once per jump.
  const [seenRange, setSeenRange] = useState(rangeKey);
  if (seenRange !== rangeKey) {
    setSeenRange(rangeKey);
    if (rangeSeries !== null) setMeasure(rangeSeries === 'xp' ? 'xp' : 'networth');
  }
  const marks = review?.marks ?? [];
  const withBand = marks.length > 0;
  const [hover, setHover] = useState<Hover>(null);
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref, 960);
  const clipId = useId();
  const events = useMemo(() => chartEvents(metrics), [metrics]);
  const block = measure === 'networth' ? metrics.netWorthLead : metrics.xpLead;
  const series = block.applies ? block.value.series : NO_SERIES;
  const layout = useMemo(
    () =>
      leadLayout(
        width,
        series,
        events.map((event) => ({
          id: event.id,
          side: event.side,
          time: event.time,
          radius: eventRadius(event.kind, event.deaths, width < NARROW_WIDTH),
        })),
        durationSeconds,
        withBand,
      ),
    [width, series, events, durationSeconds, withBand],
  );
  const byId = new Map(events.map((event) => [event.id, event]));
  // Markers are drawn and reached with Tab in time order, whichever side they are on.
  const placedById = new Map(layout.events.map((placed) => [placed.id, placed]));
  const { x, y } = layout;
  const plotRight = width - LEAD_MARGIN.right;
  const markXs = placeTurnMarks(
    marks.map((mark) => x.map(mark.at)),
    LEAD_MARGIN.left + 10,
    plotRight - 10,
  );
  const activeMark = review?.active === null || review === null ? null : marks[review.active];
  const range = review?.range ?? null;
  const rangeShown =
    range !== null && (range.series === 'xp') === (measure === 'xp') ? range : null;

  let tooltip: ReactElement | null = null;
  if (hover?.kind === 'minute') {
    const value = series[hover.minute] ?? 0;
    tooltip = (
      <Tooltip x={x.map(hover.minute * 60)} y={layout.plotTop} limit={width} placeBelow>
        <strong>{leadText(value, measure)}</strong>
        <span>at {minute(hover.minute)}</span>
      </Tooltip>
    );
  } else if (hover?.kind === 'event') {
    const event = byId.get(hover.id);
    const placed = placedById.get(hover.id);
    if (event !== undefined && placed !== undefined) {
      tooltip = (
        <Tooltip
          x={placed.x}
          y={placed.y - eventRadius(event.kind, event.deaths, width < NARROW_WIDTH) - 4}
          limit={width}
        >
          <strong>{event.title}</strong>
          {event.facts.map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
        </Tooltip>
      );
    }
  }

  return (
    <div className="game-chart">
      <div className="chart-controls">
        <fieldset className="toggle">
          <legend>Lead in</legend>
          {(['networth', 'xp'] as const).map((option) => (
            <label key={option}>
              <input
                type="radio"
                name={`${clipId}-measure`}
                value={option}
                checked={measure === option}
                onChange={() => setMeasure(option)}
              />
              <span>{option === 'networth' ? 'Net worth' : 'Experience'}</span>
            </label>
          ))}
        </fieldset>
      </div>
      {block.applies ? null : (
        <p className="reason">
          The {MEASURE_NAMES[measure]} lead is not available: {block.reason}.
        </p>
      )}
      <div className="chart-frame" ref={ref} data-evidence-root tabIndex={-1}>
        <svg
          width={width}
          height={layout.height}
          viewBox={`0 0 ${width} ${layout.height}`}
          role="group"
          aria-label={`${measure === 'networth' ? 'Net worth' : 'Experience'} lead by minute, with teamfights, towers, Roshan and first blood. The table after the chart has the values.`}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <clipPath id={`${clipId}-above`}>
              <rect x={0} y={0} width={width} height={layout.zeroY} />
            </clipPath>
            <clipPath id={`${clipId}-below`}>
              <rect
                x={0}
                y={layout.zeroY}
                width={width}
                height={layout.plotBottom - layout.zeroY + 1}
              />
            </clipPath>
          </defs>
          <g className="grid" aria-hidden="true">
            {layout.timeTicks.map((t) => (
              <line
                key={t}
                x1={x.map(t)}
                x2={x.map(t)}
                y1={layout.plotTop}
                y2={layout.stripBottom}
              />
            ))}
            {layout.leadTicks.map((tick) => (
              <line
                key={tick}
                x1={LEAD_MARGIN.left}
                x2={plotRight}
                y1={y.map(tick)}
                y2={y.map(tick)}
              />
            ))}
          </g>
          <g className="axis" aria-hidden="true">
            {layout.leadTicks.map((tick) => (
              <text
                key={tick}
                x={LEAD_MARGIN.left - 8}
                y={y.map(tick) + 4}
                textAnchor="end"
                className="axis-label"
              >
                {compact(tick)}
              </text>
            ))}
            <text x={LEAD_MARGIN.left + 8} y={layout.plotTop + 16} className="side-label">
              Radiant ahead
            </text>
            <text x={LEAD_MARGIN.left + 8} y={layout.plotBottom - 8} className="side-label">
              Dire ahead
            </text>
          </g>
          {activeMark === null || activeMark === undefined ? null : (
            <rect
              className="turn-shade"
              aria-hidden="true"
              x={x.map(activeMark.from)}
              y={layout.plotTop}
              width={Math.max(2, x.map(activeMark.to) - x.map(activeMark.from))}
              height={layout.plotBottom - layout.plotTop}
            />
          )}
          {rangeShown === null ? null : (
            <rect
              key={rangeKey}
              className="lead-band"
              data-evidence="lead-range"
              aria-hidden="true"
              x={x.map(rangeShown.fromMinute * 60)}
              y={layout.plotTop}
              width={Math.max(
                2,
                x.map(rangeShown.toMinute * 60) - x.map(rangeShown.fromMinute * 60),
              )}
              height={layout.plotBottom - layout.plotTop}
            />
          )}
          {highlight === null ? null : (
            <line
              className="moment-line"
              x1={x.map(highlight)}
              x2={x.map(highlight)}
              y1={layout.plotTop}
              y2={layout.stripBottom}
            />
          )}
          {series.length === 0 ? null : (
            <g aria-hidden="true">
              <path
                d={layout.area}
                className="area area-radiant"
                clipPath={`url(#${clipId}-above)`}
              />
              <path d={layout.area} className="area area-dire" clipPath={`url(#${clipId}-below)`} />
              <path
                d={layout.line}
                className="lead-line lead-radiant"
                clipPath={`url(#${clipId}-above)`}
              />
              <path
                d={layout.line}
                className="lead-line lead-dire"
                clipPath={`url(#${clipId}-below)`}
              />
            </g>
          )}
          <line
            className="zero-line"
            x1={LEAD_MARGIN.left}
            x2={plotRight}
            y1={layout.zeroY}
            y2={layout.zeroY}
          />
          {hover?.kind === 'minute' ? (
            <g className="crosshair" aria-hidden="true">
              <line
                x1={x.map(hover.minute * 60)}
                x2={x.map(hover.minute * 60)}
                y1={layout.plotTop}
                y2={layout.plotBottom}
              />
              <circle cx={x.map(hover.minute * 60)} cy={y.map(series[hover.minute] ?? 0)} r={4} />
            </g>
          ) : null}
          {series.length === 0 ? null : (
            <rect
              className="hit-area"
              x={LEAD_MARGIN.left}
              y={layout.plotTop}
              width={Math.max(0, plotRight - LEAD_MARGIN.left)}
              height={layout.plotBottom - layout.plotTop}
              onPointerMove={(event) => {
                const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
                const position = event.clientX - (box?.left ?? 0);
                setHover({ kind: 'minute', minute: minuteAt(x, position, series.length) });
              }}
            />
          )}
          <g className="strip" aria-hidden="true">
            <line
              x1={LEAD_MARGIN.left}
              x2={plotRight}
              y1={layout.stripCentre}
              y2={layout.stripCentre}
              className="strip-centre"
            />
            <text
              x={LEAD_MARGIN.left - 8}
              y={(layout.stripTop + layout.stripCentre) / 2 + 4}
              textAnchor="end"
              className="axis-label"
            >
              Radiant
            </text>
            <text
              x={LEAD_MARGIN.left - 8}
              y={(layout.stripCentre + layout.stripBottom) / 2 + 4}
              textAnchor="end"
              className="axis-label"
            >
              Dire
            </text>
          </g>
          <g role="list" aria-label="Events">
            {events.map((event) => {
              const placed = placedById.get(event.id);
              if (placed === undefined) return null;
              const r = eventRadius(event.kind, event.deaths, width < NARROW_WIDTH);
              return (
                <g
                  key={placed.id}
                  role="listitem"
                  tabIndex={0}
                  data-evidence={event.token}
                  className="marker"
                  transform={`translate(${placed.x} ${placed.y})`}
                  aria-label={[event.title, ...event.facts].join('. ')}
                  onPointerEnter={() => setHover({ kind: 'event', id: placed.id })}
                  onFocus={() => setHover({ kind: 'event', id: placed.id })}
                  onBlur={() => setHover(null)}
                >
                  <circle r={Math.max(12, r + 4)} className="marker-hit" />
                  <circle r={r + 3} className="marker-focus" />
                  <EventShape event={event} r={r} />
                </g>
              );
            })}
          </g>
          {layout.bandY === null || review === null ? null : (
            <g role="list" aria-label="Turning points of the review">
              {marks.map((mark, index) => {
                const cx = markXs[index] ?? x.map(mark.at);
                const bandY = layout.bandY ?? 0;
                const active = review.active === index;
                return (
                  <g
                    key={mark.number}
                    role="listitem"
                    tabIndex={0}
                    data-turn={mark.number}
                    className={active ? 'turn-mark turn-mark-active' : 'turn-mark'}
                    aria-label={`Turning point ${mark.number}, ${clock(mark.at)}: ${mark.title}. Press Enter to read it.`}
                    onPointerEnter={() => review.onActive(index, 'pointer')}
                    onPointerLeave={() => review.onActive(null, 'pointer')}
                    onFocus={() => review.onActive(index, 'focus')}
                    onBlur={() => review.onActive(null, 'focus')}
                    onClick={() => review.onOpen(index)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        review.onOpen(index);
                      }
                    }}
                  >
                    <line
                      className="turn-stem"
                      x1={cx}
                      x2={x.map(mark.at)}
                      y1={bandY + 10}
                      y2={layout.plotTop}
                    />
                    <circle cx={cx} cy={bandY} r={14} className="turn-hit" />
                    <circle
                      cx={cx}
                      cy={bandY}
                      r={10}
                      className={`turn-dot turn-${mark.favoured ?? 'even'}`}
                    />
                    <text x={cx} y={bandY + 4} textAnchor="middle" className="turn-number">
                      {mark.number}
                    </text>
                  </g>
                );
              })}
            </g>
          )}
          <TimeAxis x={x} ticks={layout.timeTicks} y={layout.axisY} />
        </svg>
        {tooltip}
      </div>
      <ul className="chart-legend" aria-label="Legend">
        <li>
          <span className="legend-swatch swatch-radiant" aria-hidden="true" />
          Radiant ahead, above the line
        </li>
        <li>
          <span className="legend-swatch swatch-dire" aria-hidden="true" />
          Dire ahead, below the line
        </li>
        <li>
          <LegendShape kind="teamfight" />
          Teamfight, sized by deaths, on the side that gained more gold
        </li>
        <li>
          <LegendShape kind="tower" />
          Tower destroyed
        </li>
        <li>
          <LegendShape kind="roshan" />
          Roshan killed
        </li>
        <li>
          <LegendShape kind="first_blood" />
          First blood
        </li>
      </ul>
      <div className="visually-hidden">
        <table>
          <caption>Lead by minute. Positive values mean Radiant was ahead.</caption>
          <thead>
            <tr>
              <th scope="col">Minute</th>
              <th scope="col">Net worth lead</th>
              <th scope="col">Experience lead</th>
            </tr>
          </thead>
          <tbody>
            {Array.from(
              {
                length: Math.max(
                  metrics.netWorthLead.applies ? metrics.netWorthLead.value.series.length : 0,
                  metrics.xpLead.applies ? metrics.xpLead.value.series.length : 0,
                ),
              },
              (_, m) => (
                <tr key={m}>
                  <th scope="row">{minute(m)}</th>
                  <td>
                    {metrics.netWorthLead.applies
                      ? (metrics.netWorthLead.value.series[m] ?? '')
                      : ''}
                  </td>
                  <td>{metrics.xpLead.applies ? (metrics.xpLead.value.series[m] ?? '') : ''}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function KeyMoments({
  metrics,
  onHighlight,
}: {
  metrics: MatchMetrics;
  onHighlight: (time: number | null) => void;
}): ReactElement {
  const moments = keyMoments(metrics);
  return (
    <div className="moments">
      <h3>Key moments</h3>
      {moments.length === 0 ? (
        <p className="reason">No lead data to pick moments from.</p>
      ) : (
        <ol>
          {moments.map((moment) => (
            <li
              key={moment.id}
              onPointerEnter={() => onHighlight(moment.time)}
              onPointerLeave={() => onHighlight(null)}
            >
              <span className="moment-time">{clock(moment.time)}</span>
              <span className="moment-text">{moment.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function GameSection({
  metrics,
  durationSeconds,
  review = null,
}: {
  metrics: MatchMetrics;
  durationSeconds: number;
  review?: ChartReview | null;
}): ReactElement {
  const [highlight, setHighlight] = useState<number | null>(null);
  return (
    <section className="section game" aria-labelledby="game-heading">
      <h2 id="game-heading">How the game went</h2>
      <div className="game-grid">
        <GameChart
          metrics={metrics}
          durationSeconds={durationSeconds}
          highlight={highlight}
          review={review}
        />
        <KeyMoments metrics={metrics} onHighlight={setHighlight} />
      </div>
    </section>
  );
}
