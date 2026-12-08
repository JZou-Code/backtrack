import { HelpHeading } from '../../../components/index.ts';
import type { MatchMetrics, MatchView } from '@backtrack/shared';
import type { ReactElement } from 'react';
import { number, signed } from '../format.ts';
import { GameImage, initials } from '../GameImage.tsx';
import { heroIcon } from '../images.ts';
import {
  laneReport,
  sideName,
  type LaneCard,
  type LaneDiff,
  type LanePlayer,
  type LaneRow,
} from '../model/index.ts';

type DiffKey = keyof LaneDiff;

const DIFFS: readonly { key: DiffKey; label: string; floor: number }[] = [
  { key: 'gold', label: 'Gold', floor: 1000 },
  { key: 'xp', label: 'XP', floor: 1000 },
  { key: 'lastHits', label: 'Last hits', floor: 10 },
];

// The largest difference of each kind across all lanes, so bars compare between lanes.
export function diffScales(cards: readonly LaneCard[]): Record<DiffKey, number> {
  const rows = cards.flatMap((card) => card.rows);
  const reach = (key: DiffKey, floor: number) =>
    Math.max(floor, ...rows.map((row) => Math.abs(row.diff?.[key] ?? 0)));
  return Object.fromEntries(DIFFS.map(({ key, floor }) => [key, reach(key, floor)])) as Record<
    DiffKey,
    number
  >;
}

export function Hero({
  player,
  images,
}: {
  player: Pick<LanePlayer, 'heroId' | 'heroName' | 'side'> | null;
  images: MatchView['images'];
}): ReactElement {
  if (player === null) return <span className="lane-hero lane-hero-empty">No one</span>;
  return (
    <span className={`lane-hero lane-hero-${player.side}`}>
      <GameImage
        src={heroIcon(images, player.heroId)}
        alt=""
        width={24}
        height={24}
        fallback={initials(player.heroName)}
      />
      <span>
        {player.heroName}
        <span className="visually-hidden">, {sideName(player.side)}</span>
      </span>
    </span>
  );
}

export function DiffRow({
  label,
  value,
  reach,
}: {
  label: string;
  value: number;
  reach: number;
}): ReactElement {
  const share = Math.min(1, Math.abs(value) / reach) * 50;
  const leader = value > 0 ? 'radiant' : value < 0 ? 'dire' : null;
  return (
    <div className="diff">
      <dt>{label}</dt>
      <dd className="diff-value diff-radiant">{leader === 'radiant' ? signed(value) : ''}</dd>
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
      <dd className="diff-value diff-dire">{leader === 'dire' ? signed(-value) : ''}</dd>
      <dd className="visually-hidden">
        {leader === null ? 'even' : `${sideName(leader)} ahead by ${number(Math.abs(value))}`}
      </dd>
    </div>
  );
}

function Pair({
  row,
  images,
  scales,
}: {
  row: LaneRow;
  images: MatchView['images'];
  scales: Record<DiffKey, number>;
}): ReactElement {
  return (
    <li
      className="pair"
      data-evidence={[row.radiant, row.dire]
        .flatMap((p) => (p === null ? [] : [`lane-${p.playerSlot}`]))
        .join(' ')}
    >
      <p className="pair-heroes">
        <Hero player={row.radiant} images={images} />
        <span className="pair-against">against</span>
        <Hero player={row.dire} images={images} />
      </p>
      {row.diff === null ? (
        <p className="reason">No comparison: {row.reason ?? 'no data'}.</p>
      ) : (
        <dl className="diffs" aria-label="Differences at 10:00">
          {DIFFS.map(({ key, label }) => (
            <DiffRow key={key} label={label} value={row.diff?.[key] ?? 0} reach={scales[key]} />
          ))}
        </dl>
      )}
    </li>
  );
}

function Split({
  label,
  radiant,
  dire,
}: {
  label: string;
  radiant: number;
  dire: number;
}): ReactElement {
  const total = radiant + dire;
  const share = total === 0 ? 50 : (radiant / total) * 100;
  return (
    <div className="split">
      <dt>{label}</dt>
      <dd className="split-value">{number(radiant)}</dd>
      <dd className="split-bar" aria-hidden="true">
        <span className="split-part fill-radiant" style={{ width: `${share}%` }} />
        <span className="split-part fill-dire" style={{ width: `${100 - share}%` }} />
      </dd>
      <dd className="split-value split-value-dire">{number(dire)}</dd>
    </div>
  );
}

function Lane({
  card,
  images,
  scales,
}: {
  card: LaneCard;
  images: MatchView['images'];
  scales: Record<DiffKey, number>;
}): ReactElement {
  const headingId = `lane-${card.laneId}`;
  return (
    <article className="lane" aria-labelledby={headingId}>
      <h3 id={headingId}>{card.name}</h3>
      {card.note === null ? null : <p className="lane-note">{card.note}</p>}
      {card.rows.length === 0 ? (
        <p className="reason">No player was in this lane.</p>
      ) : (
        <ul className="pairs">
          {card.rows.map((row, index) => (
            <Pair key={index} row={row} images={images} scales={scales} />
          ))}
        </ul>
      )}
      <div className="lane-totals">
        <h4>Lane total at 10:00</h4>
        {card.totals === null ? (
          <p className="reason">Not available: {card.totalsReason}.</p>
        ) : (
          <dl>
            <Split label="Gold" radiant={card.totals.radiant.gold} dire={card.totals.dire.gold} />
            <Split label="XP" radiant={card.totals.radiant.xp} dire={card.totals.dire.xp} />
          </dl>
        )}
      </div>
    </article>
  );
}

export function Lanes({
  metrics,
  match,
}: {
  metrics: MatchMetrics;
  match: MatchView;
}): ReactElement {
  const { cards, offLane } = laneReport(metrics);
  const scales = diffScales(cards);
  return (
    <section className="section" aria-labelledby="lanes-heading">
      <HelpHeading
        level={2}
        id="lanes-heading"
        title="Lanes at 10:00"
        label="About the lanes"
        help="Players are paired by net worth rank in their lane. Each bar points to the side that was ahead, by gold earned, experience and last hits."
      />
      <div className="lanes">
        {cards.map((card) => (
          <Lane key={card.laneId} card={card} images={match.images} scales={scales} />
        ))}
      </div>
      {offLane.length === 0 ? null : (
        <div className="off-lane">
          <h3>Not in a lane</h3>
          <ul>
            {offLane.map(({ player, reason }) => (
              <li key={player.playerSlot}>
                <Hero player={player} images={match.images} />
                <span className="off-lane-reason">
                  {sideName(player.side)}, {reason}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
