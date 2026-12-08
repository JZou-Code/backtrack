import type { MatchMetrics, MatchView, PositionPair } from '@backtrack/shared';
import type { ReactElement } from 'react';
import { sideName } from '../model/index.ts';
import { DiffRow, Hero } from './Lanes.tsx';

const BASIS_TEXT: Record<PositionPair['radiant']['basis'], string> = {
  'safe lane': 'richest in the safe lane',
  middle: 'richest in the middle',
  'off lane': 'richest in the off lane',
  'net worth': 'by net worth among the rest',
};

export interface PositionScales {
  netWorth: number;
  xp: number;
  kda: number;
}

// The largest difference of each kind across the five positions, so bars compare between them.
export function positionScales(pairs: readonly PositionPair[]): PositionScales {
  const reach = (values: number[], floor: number) =>
    Math.max(floor, ...values.map((value) => Math.abs(value)));
  return {
    netWorth: reach(
      pairs.map((p) => p.netWorthDifference),
      1000,
    ),
    xp: reach(
      pairs.map((p) => p.xpDifference),
      1000,
    ),
    kda: reach(
      pairs.map((p) => p.kdaRadiant - p.kdaDire),
      1,
    ),
  };
}

function ratio(value: number): string {
  return value.toFixed(1);
}

function kdaText(player: PositionPair['radiant']): string {
  return `${player.kills}/${player.deaths}/${player.assists}`;
}

// K/D/A of both players, with the bar pointing to the higher (kills plus assists) per death.
function KdaRow({ pair, reach }: { pair: PositionPair; reach: number }): ReactElement {
  const value = pair.kdaRadiant - pair.kdaDire;
  const share = Math.min(1, Math.abs(value) / reach) * 50;
  const leader = value > 0 ? 'radiant' : value < 0 ? 'dire' : null;
  return (
    <div className="diff">
      <dt>K/D/A</dt>
      <dd className="diff-value diff-radiant">{kdaText(pair.radiant)}</dd>
      <dd className="diff-bar" aria-hidden="true">
        <span
          className={leader === null ? 'diff-fill' : `diff-fill fill-${leader}`}
          style={
            leader === 'radiant'
              ? { right: '50%', width: `${share}%` }
              : { left: '50%', width: `${share}%` }
          }
        />
      </dd>
      <dd className="diff-value diff-dire">{kdaText(pair.dire)}</dd>
      <dd className="visually-hidden">
        {leader === null
          ? 'even'
          : `${sideName(leader)} ahead, ${ratio(Math.max(pair.kdaRadiant, pair.kdaDire))} kills and assists per death against ${ratio(Math.min(pair.kdaRadiant, pair.kdaDire))}`}
      </dd>
    </div>
  );
}

function PositionRow({
  pair,
  images,
  scales,
}: {
  pair: PositionPair;
  images: MatchView['images'];
  scales: PositionScales;
}): ReactElement {
  const headingId = `position-${pair.position}`;
  return (
    <li
      className="position"
      aria-labelledby={headingId}
      data-evidence={`position-${pair.position}`}
    >
      <div className="position-head">
        <h3 id={headingId}>Position {pair.position}</h3>
        <p className="position-basis">
          {pair.radiant.basis === pair.dire.basis
            ? `Both ${BASIS_TEXT[pair.radiant.basis]}`
            : `Radiant ${BASIS_TEXT[pair.radiant.basis]}, Dire ${BASIS_TEXT[pair.dire.basis]}`}
        </p>
      </div>
      <p className="pair-heroes">
        <Hero player={pair.radiant} images={images} />
        <span className="pair-against">against</span>
        <Hero player={pair.dire} images={images} />
      </p>
      <dl className="diffs" aria-label={`Position ${pair.position} at the end of the game`}>
        <DiffRow label="Net worth" value={pair.netWorthDifference} reach={scales.netWorth} />
        <DiffRow label="XP" value={pair.xpDifference} reach={scales.xp} />
        <KdaRow pair={pair} reach={scales.kda} />
      </dl>
    </li>
  );
}

export function Positions({
  metrics,
  match,
}: {
  metrics: MatchMetrics;
  match: MatchView;
}): ReactElement {
  const block = metrics.positions;
  return (
    <section className="section" aria-labelledby="positions-heading">
      <h2 id="positions-heading">By position at the end</h2>
      {block.applies ? (
        <>
          <p className="section-note">
            Positions 1 to 3 are the richest player of the safe lane, the middle and the off lane;
            the other two are 4 and 5 by net worth. Each bar points to the side that was ahead at
            the end, by net worth, experience and kills plus assists per death.
          </p>
          <ol className="positions">
            {block.value.pairs.map((pair) => (
              <PositionRow
                key={pair.position}
                pair={pair}
                images={match.images}
                scales={positionScales(block.value.pairs)}
              />
            ))}
          </ol>
        </>
      ) : (
        <p className="reason">Not available: {block.reason}.</p>
      )}
    </section>
  );
}
