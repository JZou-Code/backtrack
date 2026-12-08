import { DamageTakenBlock, LaneHeatmap, PlayerEvents } from './PlayerExtras.tsx';
import { HelpHeading } from '../../../components/index.ts';
import type { MatchMetrics, MatchView, PatchChanges, PlayerMetrics, Side } from '@backtrack/shared';
import type { Loaded } from '../../../api/index.ts';
import { PlayerPatchNotes } from './PatchChanges.tsx';
import { useId, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  compact,
  ITEM_WIDTH,
  minuteAt,
  TIMELINE_MARGIN,
  timelineLayout,
  TimeAxis,
  Tooltip,
  useWidth,
} from '../charts/index.ts';
import { clock, dateTime, minute, number, percent } from '../format.ts';
import { GameImage, initials } from '../GameImage.tsx';
import { heroPortrait, itemImage } from '../images.ts';
import { benchmarkRows, benchmarkValue, otherSide, sideName, winningSide } from '../model/index.ts';

type Curve = 'gold' | 'xp';

const NONE: readonly never[] = [];

interface Opponent {
  player: PlayerMetrics | null;
  reason: string;
}

function laneOpponent(player: PlayerMetrics, metrics: MatchMetrics): Opponent {
  if (!player.laning.applies) return { player: null, reason: player.laning.reason };
  const { comparison } = player.laning.value;
  if (!comparison.applies) return { player: null, reason: comparison.reason };
  if (!comparison.value.pair.applies) return { player: null, reason: comparison.value.pair.reason };
  const slot = comparison.value.pair.value.opponent.playerSlot;
  const opponent = metrics.players.find((p) => p.playerSlot === slot) ?? null;
  return { player: opponent, reason: opponent === null ? 'the opponent is not in the data' : '' };
}

function laneLine(player: PlayerMetrics): string {
  if (!player.laning.applies) return `No lane: ${player.laning.reason}`;
  const { lane, roaming, comparison } = player.laning.value;
  if (roaming) return 'Roaming, so no lane comparison';
  const name = `${lane.charAt(0).toUpperCase()}${lane.slice(1)}${lane.endsWith('jungle') ? '' : ' lane'}`;
  if (!comparison.applies) return name;
  return `${name}, net worth rank ${comparison.value.rank} of ${comparison.value.ownPlayers}`;
}

function Timeline({
  player,
  opponent,
  durationSeconds,
  images,
}: {
  player: PlayerMetrics;
  opponent: Opponent;
  durationSeconds: number;
  images: MatchView['images'];
}): ReactElement {
  const [curve, setCurve] = useState<Curve>('gold');
  const [hoverMinute, setHoverMinute] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref, 720);
  const name = useId();
  const items = player.itemTimings.applies ? player.itemTimings.value.items : NONE;
  const deathTimes = player.deaths.applies ? player.deaths.value.times : NONE;
  const own = player.series.applies ? player.series.value[curve] : NONE;
  const theirs =
    opponent.player !== null && opponent.player.series.applies
      ? opponent.player.series.value[curve]
      : NONE;
  const layout = useMemo(
    () =>
      timelineLayout(
        width,
        durationSeconds,
        items.map((item) => ({ key: item.key, time: item.time })),
        deathTimes,
        [own, theirs].filter((series) => series.length > 0),
      ),
    [width, durationSeconds, items, deathTimes, own, theirs],
  );
  const { x, y } = layout;
  const right = width - TIMELINE_MARGIN.right;
  const curveName = curve === 'gold' ? 'gold earned' : 'experience';
  const otherName = opponent.player?.heroName;
  const ownSide: Side = player.side;

  return (
    <div
      className="timeline"
      data-evidence-root
      data-evidence={`series-${player.playerSlot}`}
      tabIndex={-1}
    >
      <div className="chart-controls">
        <fieldset className="toggle">
          <legend>Curve</legend>
          {(['gold', 'xp'] as const).map((option) => (
            <label key={option}>
              <input
                type="radio"
                name={`${name}-curve`}
                value={option}
                checked={curve === option}
                onChange={() => setCurve(option)}
              />
              <span>{option === 'gold' ? 'Gold earned' : 'Experience'}</span>
            </label>
          ))}
        </fieldset>
        <ul className="curve-legend" aria-label="Lines">
          <li>
            <span className={`line-key line-${ownSide}`} aria-hidden="true" />
            {player.heroName}
          </li>
          {opponent.player === null ? (
            <li className="reason">No lane opponent: {opponent.reason}</li>
          ) : (
            <li>
              <span className={`line-key line-${otherSide(ownSide)}`} aria-hidden="true" />
              {otherName}, lane opponent
            </li>
          )}
        </ul>
      </div>
      <div className="chart-frame timeline-frame" ref={ref}>
        <svg
          width={width}
          height={layout.height}
          viewBox={`0 0 ${width} ${layout.height}`}
          role="img"
          aria-label={`${player.heroName}: major items, deaths and ${curveName} over the game.`}
          onPointerLeave={() => setHoverMinute(null)}
        >
          <g className="grid" aria-hidden="true">
            {layout.timeTicks.map((t) => (
              <line key={t} x1={x.map(t)} x2={x.map(t)} y1={0} y2={layout.curveBottom} />
            ))}
            {layout.valueTicks.map((tick) => (
              <line
                key={tick}
                x1={TIMELINE_MARGIN.left}
                x2={right}
                y1={y.map(tick)}
                y2={y.map(tick)}
              />
            ))}
          </g>
          <g className="axis" aria-hidden="true">
            <text
              x={TIMELINE_MARGIN.left - 8}
              y={layout.itemsHeight / 2 + 4}
              textAnchor="end"
              className="axis-label"
            >
              Items
            </text>
            <text
              x={TIMELINE_MARGIN.left - 8}
              y={layout.deathsY + 4}
              textAnchor="end"
              className="axis-label"
            >
              Deaths
            </text>
            <text
              x={TIMELINE_MARGIN.left - 8}
              y={layout.bandsY + 4}
              textAnchor="end"
              className="axis-label"
            >
              Per 10 min
            </text>
            {layout.valueTicks.map((tick) => (
              <text
                key={tick}
                x={TIMELINE_MARGIN.left - 8}
                y={y.map(tick) + 4}
                textAnchor="end"
                className="axis-label"
              >
                {compact(tick)}
              </text>
            ))}
          </g>
          {player.deaths.applies ? (
            <g aria-hidden="true">
              <line
                className="row-line"
                x1={TIMELINE_MARGIN.left}
                x2={right}
                y1={layout.deathsY}
                y2={layout.deathsY}
              />
              {deathTimes.map((t, i) => (
                <g
                  key={`${t}-${i}`}
                  data-evidence={`death-${player.playerSlot}-${t}`}
                  className="death"
                  transform={`translate(${x.map(t)} ${layout.deathsY})`}
                >
                  <path d="M-4 -4 L4 4 M4 -4 L-4 4" />
                </g>
              ))}
              {player.deaths.value.perTenMinutes.map((band) => (
                <text
                  key={band.from}
                  x={x.map((band.from + Math.min(band.to, durationSeconds)) / 2)}
                  y={layout.bandsY + 4}
                  textAnchor="middle"
                  className="band-count"
                >
                  {band.count}
                </text>
              ))}
            </g>
          ) : (
            <text x={TIMELINE_MARGIN.left + 4} y={layout.deathsY + 4} className="reason-text">
              Deaths not available: {player.deaths.reason}
            </text>
          )}
          {layout.lines.length === 0 ? (
            <text
              x={TIMELINE_MARGIN.left + 8}
              y={(layout.curveTop + layout.curveBottom) / 2}
              className="reason-text"
            >
              No {curveName} series: {player.series.applies ? 'none' : player.series.reason}
            </text>
          ) : (
            <g aria-hidden="true">
              {theirs.length > 0 ? (
                <path d={layout.lines[1]} className={`curve curve-${otherSide(ownSide)}`} />
              ) : null}
              <path d={layout.lines[0]} className={`curve curve-${ownSide}`} />
            </g>
          )}
          {hoverMinute === null ? null : (
            <line
              className="crosshair-line"
              x1={x.map(hoverMinute * 60)}
              x2={x.map(hoverMinute * 60)}
              y1={layout.curveTop}
              y2={layout.curveBottom}
            />
          )}
          {own.length === 0 ? null : (
            <rect
              className="hit-area"
              x={TIMELINE_MARGIN.left}
              y={layout.curveTop}
              width={Math.max(0, right - TIMELINE_MARGIN.left)}
              height={layout.curveBottom - layout.curveTop}
              onPointerMove={(event) => {
                const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
                setHoverMinute(minuteAt(x, event.clientX - (box?.left ?? 0), own.length));
              }}
            />
          )}
          <TimeAxis x={x} ticks={layout.timeTicks} y={layout.axisY} />
        </svg>
        <ol
          className="timeline-items"
          style={{ height: layout.itemsHeight }}
          aria-label="Major items by purchase time"
        >
          {player.itemTimings.applies ? (
            layout.items.map((placed) => {
              const item = items.find((i) => i.key === placed.key);
              if (item === undefined) return null;
              return (
                <li
                  key={placed.key}
                  style={{ left: placed.left, top: placed.top }}
                  data-evidence={`item-${player.playerSlot}-${item.key}`}
                >
                  <GameImage
                    src={itemImage(images, item.key)}
                    alt={`${item.name}, bought at ${clock(item.time)}`}
                    title={`${item.name}, ${number(item.cost)} gold`}
                    width={ITEM_WIDTH}
                    height={24}
                    fallback={initials(item.name)}
                  />
                  <span className="item-time" aria-hidden="true">
                    {clock(item.time)}
                  </span>
                </li>
              );
            })
          ) : (
            <li className="reason timeline-reason">
              Items not available: {player.itemTimings.reason}
            </li>
          )}
          {player.itemTimings.applies && items.length === 0 ? (
            <li className="reason timeline-reason">
              No items costing {number(player.itemTimings.value.costThreshold)} or more.
            </li>
          ) : null}
        </ol>
        {hoverMinute === null ? null : (
          <Tooltip x={x.map(hoverMinute * 60)} y={layout.curveTop} limit={width} placeBelow>
            <strong>{minute(hoverMinute)}</strong>
            <span>
              {player.heroName}: {number(own[hoverMinute] ?? 0)} {curveName}
            </span>
            {theirs.length > 0 ? (
              <span>
                {otherName}: {number(theirs[hoverMinute] ?? 0)} {curveName}
              </span>
            ) : null}
          </Tooltip>
        )}
      </div>
    </div>
  );
}

function DeathNote({ player }: { player: PlayerMetrics }): ReactElement | null {
  if (!player.deaths.applies) return null;
  const { found, total, mismatch, source } = player.deaths.value;
  const from = source === 'deaths_log' ? "the player's death log" : "the other players' kill logs";
  return (
    <p className="timeline-note">
      {found} death times from {from}.
      {mismatch === null ? null : ` ${mismatchText(total, found, mismatch.kind)}`}
    </p>
  );
}

// What the stored matches showed (docs/metrics.md): extra entries are kills the hero came back
// from, which the scoreboard counts neither as deaths nor as the killer's kills; missing entries
// are deaths to units that are not heroes, which OpenDota's killed_by names. Which entries are
// the extra ones is not in the data.
export function mismatchText(
  total: number,
  found: number,
  kind: 'more_in_logs' | 'fewer_in_logs',
): string {
  if (kind === 'more_in_logs') {
    return `The scoreboard counts ${total} deaths, but the kill logs hold ${found} kills of this hero. The extra ${found - total} are kills the hero came back from, such as Wraith King's Reincarnation, which the scoreboard does not count. The data does not say which ones, so the timeline shows all ${found}.`;
  }
  return `The scoreboard counts ${total} deaths, but only ${found} were kills by heroes, which the kill logs list with a time. The other ${total - found} were by creeps, towers, neutrals or the fountain, which the kill logs leave out, so the timeline shows the ${found} with a time.`;
}

function Marks({ player }: { player: PlayerMetrics }): ReactElement {
  return (
    <div className="marks">
      <h3>Gold and experience</h3>
      {player.goldXp.applies ? (
        <table>
          <thead>
            <tr>
              <th scope="col">At</th>
              <th scope="col" className="num">
                Gold earned
              </th>
              <th scope="col" className="num">
                Experience
              </th>
            </tr>
          </thead>
          <tbody>
            {player.goldXp.value.map((mark) => (
              <tr key={mark.minute}>
                <th scope="row">{minute(mark.minute)}</th>
                {mark.value.applies ? (
                  <>
                    <td className="num">{number(mark.value.value.gold)}</td>
                    <td className="num">{number(mark.value.value.xp)}</td>
                  </>
                ) : (
                  <td colSpan={2} className="reason">
                    {mark.value.reason}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="reason">Not available: {player.goldXp.reason}.</p>
      )}
    </div>
  );
}

function Benchmarks({
  player,
  fetchedAt,
}: {
  player: PlayerMetrics;
  fetchedAt: string;
}): ReactElement {
  return (
    <div className="benchmarks">
      {player.benchmarks.applies ? (
        <>
          <HelpHeading
            level={3}
            title={`Against other games on ${player.heroName}`}
            label="About these comparisons"
            help={`Each bar is the share of games on this hero that this game beat. The percentiles come from OpenDota, which compares the game with games on this hero at every rank that it took in during the hour before this match was read here (${dateTime(fetchedAt)}), not with games of the same patch. Its API documentation does not say which games; its source code does.`}
          />
          <table>
            <thead>
              <tr>
                <th scope="col">Stat</th>
                <th scope="col" className="num">
                  Value
                </th>
                <th scope="col">Share beaten</th>
              </tr>
            </thead>
            <tbody>
              {benchmarkRows(player.benchmarks.value).map((row) => (
                <tr key={row.key} data-evidence={`benchmark-${player.playerSlot}-${row.key}`}>
                  <th scope="row">{row.label}</th>
                  <td className="num">{benchmarkValue(row.raw)}</td>
                  <td className="pct">
                    <span className="bar-track" aria-hidden="true">
                      <span
                        className={`bar-fill fill-${player.side}`}
                        style={{ width: `${(row.pct ?? 0) * 100}%` }}
                      />
                    </span>
                    <span className="num">{percent(row.pct)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <>
          <h3>Against other games on {player.heroName}</h3>
          <p className="reason">Not available: {player.benchmarks.reason}.</p>
        </>
      )}
    </div>
  );
}

export interface PlayerPanelProps {
  match: MatchView;
  metrics: MatchMetrics;
  slot: number;
  onSelect: (slot: number) => void;
  patchChanges?: Loaded<PatchChanges>;
}

export function PlayerPanel({
  match,
  metrics,
  slot,
  onSelect,
  patchChanges = { status: 'idle' },
}: PlayerPanelProps): ReactElement | null {
  const player = metrics.players.find((p) => p.playerSlot === slot);
  const view = match.players.find((p) => p.playerSlot === slot);
  if (player === undefined || view === undefined) return null;
  const opponent = laneOpponent(player, metrics);
  const won = winningSide(match) === player.side;
  return (
    <section className={`section player player-${player.side}`} aria-labelledby="player-heading">
      <div className="player-head">
        <GameImage
          src={heroPortrait(match.images, player.heroId)}
          alt=""
          width={128}
          height={72}
          fallback={initials(player.heroName)}
          className="player-portrait"
        />
        <div className="player-title">
          <h2 id="player-heading">{player.heroName}</h2>
          <p>
            <span className={`swatch swatch-${player.side}`} aria-hidden="true" />
            {sideName(player.side)}, {won ? 'won' : 'lost'}. {laneLine(player)}.
          </p>
        </div>
        <dl className="player-stats">
          <div>
            <dt>K/D/A</dt>
            <dd>
              {view.kills}/{view.deaths}/{view.assists}
            </dd>
          </div>
          <div>
            <dt>Net worth</dt>
            <dd>{number(view.netWorth)}</dd>
          </div>
          <div>
            <dt>GPM/XPM</dt>
            <dd>
              {view.goldPerMin}/{view.xpPerMin}
            </dd>
          </div>
        </dl>
        <label className="player-pick">
          <span>Player</span>
          <select value={slot} onChange={(event) => onSelect(Number(event.target.value))}>
            {(['radiant', 'dire'] as const).map((side) => (
              <optgroup key={side} label={sideName(side)}>
                {match.players
                  .filter((p) => p.side === side)
                  .map((p) => (
                    <option key={p.playerSlot} value={p.playerSlot}>
                      {p.heroName}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>
      <div className="player-body">
        <div className="player-main">
          <Timeline
            player={player}
            opponent={opponent}
            durationSeconds={match.durationSeconds}
            images={match.images}
          />
          <DeathNote player={player} />
          <PlayerPatchNotes match={match} player={player} loaded={patchChanges} />
        </div>
        <div className="player-side">
          <Marks player={player} />
          <Benchmarks player={player} fetchedAt={match.fetchedAt} />
          <PlayerEvents player={player} />
          <DamageTakenBlock player={player} />
          <LaneHeatmap player={player} map={metrics.map} />
        </div>
      </div>
    </section>
  );
}
