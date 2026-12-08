import type { MatchMetrics, MatchView, PositionPair, Side } from '@backtrack/shared';
import type { ReactElement } from 'react';
import { HelpHeading } from '../../../components/index.ts';
import { number } from '../format.ts';
import { sideName } from '../model/index.ts';
import { Hero } from './Lanes.tsx';

const BASIS_TEXT: Record<PositionPair['radiant']['basis'], string> = {
  'safe lane': 'richest in the safe lane',
  middle: 'richest in the middle',
  'off lane': 'richest in the off lane',
  'support off lane': 'support in the off lane',
  'support roaming': 'support roaming or in the jungle',
  'support safe lane': 'support in the safe lane',
  'net worth': 'by net worth, as the lanes do not tell',
};

export interface PositionScales {
  netWorth: number;
  xp: number;
  kda: number;
}

// The largest value of each stat among the ten players, so bars compare across the five rows.
export function positionScales(pairs: readonly PositionPair[]): PositionScales {
  const players = pairs.flatMap((pair) => [pair.radiant, pair.dire]);
  const kda = pairs.flatMap((pair) => [pair.kdaRadiant, pair.kdaDire]);
  return {
    netWorth: Math.max(1, ...players.map((p) => p.netWorth)),
    xp: Math.max(1, ...players.map((p) => p.xp)),
    kda: Math.max(1, ...kda),
  };
}

export interface DuelStat {
  label: string;
  radiant: number;
  dire: number;
  // The text beside each bar: the value, or K/D/A for the ratio.
  radiantText: string;
  direText: string;
  // The difference as printed in the better side's pill, without the sign.
  difference: string;
  // Printed after the difference: KDA for the ratio, nothing for an amount.
  unit: string | null;
  // The better side; null when even.
  leader: Side | null;
}

function kdaText(player: PositionPair['radiant']): string {
  return `${player.kills}/${player.deaths}/${player.assists}`;
}

// The three stats of a pair. K/D/A is compared by (kills + assists) per death, to a tenth: a
// difference that rounds to nothing is even.
export function duelStats(pair: PositionPair): DuelStat[] {
  const leaderOf = (radiant: number, dire: number): Side | null =>
    radiant > dire ? 'radiant' : dire > radiant ? 'dire' : null;
  const kdaDifference = Math.round(Math.abs(pair.kdaRadiant - pair.kdaDire) * 10) / 10;
  return [
    {
      label: 'Net worth',
      radiant: pair.radiant.netWorth,
      dire: pair.dire.netWorth,
      radiantText: number(pair.radiant.netWorth),
      direText: number(pair.dire.netWorth),
      difference: number(Math.abs(pair.radiant.netWorth - pair.dire.netWorth)),
      unit: null,
      leader: leaderOf(pair.radiant.netWorth, pair.dire.netWorth),
    },
    {
      label: 'XP',
      radiant: pair.radiant.xp,
      dire: pair.dire.xp,
      radiantText: number(pair.radiant.xp),
      direText: number(pair.dire.xp),
      difference: number(Math.abs(pair.radiant.xp - pair.dire.xp)),
      unit: null,
      leader: leaderOf(pair.radiant.xp, pair.dire.xp),
    },
    {
      label: 'K/D/A',
      radiant: pair.kdaRadiant,
      dire: pair.kdaDire,
      radiantText: kdaText(pair.radiant),
      direText: kdaText(pair.dire),
      difference: kdaDifference.toFixed(1),
      unit: 'KDA',
      leader: kdaDifference === 0 ? null : leaderOf(pair.kdaRadiant, pair.kdaDire),
    },
  ];
}

function DuelValue({ side, stat }: { side: Side; stat: DuelStat }): ReactElement {
  const leads = stat.leader === side;
  return (
    <dd
      className={
        leads ? `duel-value duel-value-${side} duel-leader` : `duel-value duel-value-${side}`
      }
    >
      <span className="visually-hidden">{sideName(side)} </span>
      {side === 'radiant' ? stat.radiantText : stat.direText}
    </dd>
  );
}

// The bar grows outward from the value beside the label; the better side has the difference as a
// pill at the bar's tip.
function DuelBar({
  side,
  stat,
  reach,
}: {
  side: Side;
  stat: DuelStat;
  reach: number;
}): ReactElement {
  const value = side === 'radiant' ? stat.radiant : stat.dire;
  const share = Math.max(0, Math.min(1, value / reach));
  const leads = stat.leader === side;
  return (
    <dd className={leads ? `duel-track duel-${side} duel-leader` : `duel-track duel-${side}`}>
      <span
        className="duel-bar"
        aria-hidden="true"
        style={{ width: `calc((100% - var(--pill-room)) * ${share})` }}
      />
      {leads ? (
        <span className="duel-delta">
          +{stat.difference}
          {stat.unit === null ? null : ` ${stat.unit}`}
          <span className="visually-hidden">
            {stat.unit === null ? ' ahead' : ' ahead, kills plus assists per death'}
          </span>
        </span>
      ) : null}
    </dd>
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
  const reach = [scales.netWorth, scales.xp, scales.kda];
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
      <div className="duel-hero duel-hero-radiant">
        <Hero player={pair.radiant} images={images} />
      </div>
      <dl className="duel" aria-label={`Position ${pair.position} at the end of the game`}>
        {duelStats(pair).map((stat, index) => (
          <div key={stat.label} className="duel-stat">
            <dt>{stat.label}</dt>
            <DuelBar side="radiant" stat={stat} reach={reach[index] ?? 1} />
            <DuelValue side="radiant" stat={stat} />
            <DuelValue side="dire" stat={stat} />
            <DuelBar side="dire" stat={stat} reach={reach[index] ?? 1} />
          </div>
        ))}
      </dl>
      <div className="duel-hero duel-hero-dire">
        <Hero player={pair.dire} images={images} />
      </div>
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
      <HelpHeading
        level={2}
        id="positions-heading"
        title="By position at the end"
        label="About the positions"
        help="Positions 1 to 3 are the richest player of the safe lane, the middle and the off lane. Of the other two, the one in the off lane is 4 and the one in the safe lane 5; a player roaming or in the jungle is 4 beside a safe lane 5. When the lanes do not tell them apart, the richer is 4, and the row says by net worth. Each value is that player's own at the end, and its bar is drawn against the largest of the ten players. The better side's value is in full strength and its bar solid, with the difference in a pill at the bar's tip. K/D/A is compared by kills plus assists per death: its pill, such as +0.3 KDA, is how much higher that ratio is."
      />
      {block.applies ? (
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
      ) : (
        <p className="reason">Not available: {block.reason}.</p>
      )}
    </section>
  );
}
