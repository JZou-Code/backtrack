import { HelpHeading } from '../../../components/index.ts';
import type { ItemRef, MatchMetrics, MatchView, PlayerView, Side } from '@backtrack/shared';
import { useCallback, useState, type ReactElement } from 'react';
import { FloatingTip, type TipAnchor } from '../charts/index.ts';
import { clock, number } from '../format.ts';
import { GameImage, initials } from '../GameImage.tsx';
import { heroPortrait, itemImage } from '../images.ts';
import { sideName, winningSide } from '../model/index.ts';

// First purchase times of each player's major items, by item key.
function purchaseTimes(metrics: MatchMetrics | null, slot: number): Map<string, number> {
  const player = metrics?.players.find((p) => p.playerSlot === slot);
  if (player === undefined || !player.itemTimings.applies) return new Map();
  return new Map(player.itemTimings.value.items.map((item) => [item.key, item.time]));
}

// Hero and building damage per player, from the radar block. null when the match has neither.
function damageBySlot(
  metrics: MatchMetrics | null,
): Map<number, { hero: number | null; tower: number | null }> | null {
  if (metrics === null || !metrics.radar.applies) return null;
  const { axes, players } = metrics.radar.value;
  if (!axes.includes('damage') && !axes.includes('push')) return null;
  return new Map(
    players.map((player) => [
      player.playerSlot,
      { hero: player.values.damage?.raw ?? null, tower: player.values.push?.raw ?? null },
    ]),
  );
}

function amount(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : number(value);
}

type ShowTip = (target: HTMLElement, lines: string[]) => void;

function Item({
  item,
  match,
  times,
  neutral = false,
  onShow,
  onHide,
}: {
  item: ItemRef;
  match: MatchView;
  times: Map<string, number>;
  neutral?: boolean;
  onShow: ShowTip;
  onHide: () => void;
}): ReactElement {
  const time = item.key === null ? undefined : times.get(item.key);
  const lines = [
    item.name,
    ...(neutral ? ['Neutral item'] : []),
    ...(time === undefined ? [] : [`Bought at ${clock(time)}`]),
  ];
  const label = lines.join('. ');
  // Only an item with a purchase time takes focus: it has something to show beyond its name.
  return (
    <li className={neutral ? 'item item-neutral' : 'item'}>
      <span
        className="item-hit"
        tabIndex={time === undefined ? undefined : 0}
        role={time === undefined ? undefined : 'img'}
        aria-label={time === undefined ? undefined : label}
        onPointerEnter={(event) => onShow(event.currentTarget, lines)}
        onPointerLeave={onHide}
        onFocus={(event) => onShow(event.currentTarget, lines)}
        onBlur={onHide}
      >
        <GameImage
          src={itemImage(match.images, item.key)}
          alt={time === undefined ? label : ''}
          width={neutral ? 26 : 36}
          height={26}
          fallback={initials(item.name)}
        />
      </span>
    </li>
  );
}

function TeamTable({
  match,
  metrics,
  side,
  maxNetWorth,
  selectedSlot,
  onSelect,
  onShow,
  onHide,
}: {
  match: MatchView;
  metrics: MatchMetrics | null;
  side: Side;
  maxNetWorth: number;
  selectedSlot: number | null;
  onSelect: ((slot: number) => void) | null;
  onShow: ShowTip;
  onHide: () => void;
}): ReactElement {
  const players = match.players.filter((player: PlayerView) => player.side === side);
  const won = winningSide(match) === side;
  const damage = damageBySlot(metrics);
  return (
    <table className={`scoreboard scoreboard-${side}`}>
      <colgroup>
        <col className="col-hero" />
        <col />
        <col />
        <col className="col-networth" />
        <col />
        <col />
        {damage === null ? null : (
          <>
            <col />
            <col />
          </>
        )}
        <col className="col-items" />
      </colgroup>
      <caption>
        <span className="team-caption">
          <span className={`swatch swatch-${side}`} aria-hidden="true" />
          {sideName(side)}
          {won ? <span className="team-result">won</span> : null}
        </span>
      </caption>
      <thead>
        <tr>
          <th scope="col">Hero</th>
          <th scope="col" className="num">
            Level
          </th>
          <th scope="col" className="num">
            K/D/A
          </th>
          <th scope="col" className="num networth-head">
            Net worth
          </th>
          <th scope="col" className="num">
            LH/DN
          </th>
          <th scope="col" className="num">
            GPM/XPM
          </th>
          {damage === null ? null : (
            <>
              <th scope="col" className="num">
                Hero dmg
              </th>
              <th scope="col" className="num">
                Tower dmg
              </th>
            </>
          )}
          <th scope="col">Items</th>
        </tr>
      </thead>
      <tbody>
        {players.length === 0 ? (
          <tr>
            <td colSpan={damage === null ? 7 : 9} className="reason">
              No players on this side.
            </td>
          </tr>
        ) : null}
        {players.map((player) => {
          const selected = player.playerSlot === selectedSlot;
          const times = purchaseTimes(metrics, player.playerSlot);
          return (
            <tr
              key={player.playerSlot}
              data-evidence={`row-${player.playerSlot}`}
              className={selected ? 'is-selected' : undefined}
              onClick={onSelect === null ? undefined : () => onSelect(player.playerSlot)}
            >
              <th scope="row">
                <span className="hero-cell">
                  <GameImage
                    src={heroPortrait(match.images, player.heroId)}
                    alt=""
                    width={48}
                    height={27}
                    fallback={initials(player.heroName)}
                  />
                  {onSelect === null ? (
                    <span className="hero-name">{player.heroName}</span>
                  ) : (
                    <button
                      type="button"
                      className="hero-name"
                      aria-pressed={selected}
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelect(player.playerSlot);
                      }}
                    >
                      {player.heroName}
                    </button>
                  )}
                </span>
              </th>
              <td className="num">{player.level}</td>
              <td className="num">
                {player.kills}/{player.deaths}/{player.assists}
              </td>
              <td className="num networth">
                <span>{number(player.netWorth)}</span>
                <span className="bar-track" aria-hidden="true">
                  <span
                    className={`bar-fill fill-${side}`}
                    style={{
                      width: `${maxNetWorth === 0 ? 0 : (player.netWorth / maxNetWorth) * 100}%`,
                    }}
                  />
                </span>
              </td>
              <td className="num">
                {player.lastHits}/{player.denies}
              </td>
              <td className="num">
                {player.goldPerMin}/{player.xpPerMin}
              </td>
              {damage === null ? null : (
                <>
                  <td className="num">{amount(damage.get(player.playerSlot)?.hero)}</td>
                  <td className="num">{amount(damage.get(player.playerSlot)?.tower)}</td>
                </>
              )}
              <td>
                <ul className="items" aria-label={`${player.heroName} items`}>
                  {player.items.map((item, index) => (
                    <Item
                      key={`${item.id}-${index}`}
                      item={item}
                      match={match}
                      times={times}
                      onShow={onShow}
                      onHide={onHide}
                    />
                  ))}
                  {Array.from({ length: Math.max(0, 6 - player.items.length) }, (_, index) => (
                    <li key={`empty-${index}`} className="item item-empty" aria-hidden="true" />
                  ))}
                  {player.neutralItem === null ? (
                    <li className="item item-neutral item-empty" aria-hidden="true" />
                  ) : (
                    <Item
                      item={player.neutralItem}
                      match={match}
                      times={times}
                      neutral
                      onShow={onShow}
                      onHide={onHide}
                    />
                  )}
                </ul>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export interface ScoreboardProps {
  match: MatchView;
  metrics: MatchMetrics | null;
  selectedSlot: number | null;
  // null when there is no player detail to select for.
  onSelect: ((slot: number) => void) | null;
}

export function Scoreboard({
  match,
  metrics,
  selectedSlot,
  onSelect,
}: ScoreboardProps): ReactElement {
  const maxNetWorth = Math.max(0, ...match.players.map((player) => player.netWorth));
  const [tip, setTip] = useState<TipAnchor | null>(null);
  const hide = useCallback(() => setTip(null), []);
  const show: ShowTip = (element, lines) => setTip({ element, lines });
  return (
    <section className="section" aria-labelledby="scoreboard-heading">
      {onSelect === null ? (
        <h2 id="scoreboard-heading">Scoreboard</h2>
      ) : (
        <HelpHeading
          level={2}
          id="scoreboard-heading"
          title="Scoreboard"
          label="About the scoreboard"
          help="Select a hero to see that player in detail below. Point at an item, or tab to it, for its name and when it was bought."
        />
      )}
      {/* One scroll area for both teams, so they move together under a single scrollbar. */}
      <div className="table-scroll">
        {(['radiant', 'dire'] as const).map((side) => (
          <TeamTable
            key={side}
            match={match}
            metrics={metrics}
            side={side}
            maxNetWorth={maxNetWorth}
            selectedSlot={selectedSlot}
            onSelect={onSelect}
            onShow={show}
            onHide={hide}
          />
        ))}
      </div>
      <FloatingTip anchor={tip} />
    </section>
  );
}
