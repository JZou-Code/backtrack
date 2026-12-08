import type { Block, DamageTaken, MapImage, PlayerMetrics } from '@backtrack/shared';
import type { ReactElement } from 'react';
import { HelpHeading } from '../../../components/index.ts';
import { clock, number, percent } from '../format.ts';
import { MapFrame, mapPoint } from './Wards.tsx';

function list(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`;
}

// Buybacks, runes picked up and disconnects of one player.
export function PlayerEvents({ player }: { player: PlayerMetrics }): ReactElement | null {
  const { buybacks, runes, connection } = player;
  if (!buybacks.applies && !runes.applies && !connection.applies) return null;
  const byRune = new Map<string, number[]>();
  if (runes.applies) {
    for (const pickup of runes.value.pickups) {
      const name = pickup.name ?? `Rune type ${pickup.code}`;
      byRune.set(name, [...(byRune.get(name) ?? []), pickup.time]);
    }
  }
  const disconnects = connection.applies ? connection.value.disconnects : [];
  return (
    <div className="player-events">
      <HelpHeading
        level={3}
        title="Buybacks and runes"
        label="About buybacks and runes"
        help="From the parsed replay. Runes are the ones picked up; a rune put in a bottle is not in the log, so a bottle carrier's count is short. Times are game time, which stops while the game is paused."
      />
      <dl>
        <div>
          <dt>Buybacks</dt>
          <dd>
            {!buybacks.applies
              ? 'Not in the data'
              : buybacks.value.length === 0
                ? 'None'
                : list(buybacks.value.map(clock))}
          </dd>
        </div>
        <div>
          <dt>Runes</dt>
          <dd>
            {!runes.applies ? (
              'Not in the data'
            ) : byRune.size === 0 ? (
              'None picked up'
            ) : (
              <ul className="rune-list">
                {[...byRune.entries()].map(([name, times]) => (
                  <li key={name}>
                    <span className="rune-name">{name}</span> {times.length}:{' '}
                    <span className="rune-times">{times.map(clock).join(', ')}</span>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        {disconnects.length === 0 ? null : (
          <div>
            <dt>Disconnected</dt>
            <dd>
              {list(
                disconnects.map((d) =>
                  d.to === null
                    ? `from ${clock(d.from)} to the end`
                    : `${clock(d.from)} to ${clock(d.to)}`,
                ),
              )}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

const PARTS: readonly { key: keyof Omit<DamageTaken, 'total' | 'byEnemyHero'>; label: string }[] = [
  { key: 'enemyHeroes', label: 'Enemy heroes' },
  { key: 'laneCreeps', label: 'Lane creeps' },
  { key: 'buildings', label: 'Towers and fountain' },
  { key: 'neutrals', label: 'Neutral creeps' },
  { key: 'bosses', label: 'Roshan and Tormentors' },
  { key: 'alliedHeroes', label: 'Allied heroes' },
  { key: 'self', label: 'Its own abilities and items' },
  { key: 'other', label: 'Summons and other units' },
];

export function DamageTakenBlock({ player }: { player: PlayerMetrics }): ReactElement | null {
  const block = player.damageTaken;
  if (!block.applies) return null;
  const taken = block.value;
  const parts = PARTS.map((part) => ({ ...part, amount: taken[part.key] })).filter(
    (part) => part.amount > 0,
  );
  const share = (amount: number) => (taken.total === 0 ? 0 : amount / taken.total);
  return (
    <div className="damage-taken">
      <HelpHeading
        level={3}
        title={`Damage taken: ${number(taken.total)}`}
        label="About damage taken"
        help="Every hit on this hero in the combat log, after armour and resistances: an enemy's damage here matches what the game counts as that enemy's hero damage. An illusion's damage counts as its hero's. Its own abilities and items are damage logged with this hero as the source, such as Armlet of Mordiggian; for Meepo that includes the clones."
      />
      <div className="damage-bar" aria-hidden="true">
        {parts.map((part) => (
          <span
            key={part.key}
            className={`damage-part damage-${part.key}`}
            style={{ width: `${share(part.amount) * 100}%` }}
          />
        ))}
      </div>
      <table className="damage-table">
        <caption className="visually-hidden">Damage taken by source</caption>
        <tbody>
          {parts.map((part) => (
            <tr key={part.key}>
              <th scope="row">
                <span className={`damage-key damage-${part.key}`} aria-hidden="true" />
                {part.label}
              </th>
              <td>{number(part.amount)}</td>
              <td>{percent(share(part.amount))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {taken.byEnemyHero.length === 0 ? null : (
        <p className="damage-heroes">
          Most from{' '}
          {list(
            taken.byEnemyHero
              .slice(0, 3)
              .map((hero) => `${hero.heroName} (${number(hero.amount)})`),
          )}
          .
        </p>
      )}
    </div>
  );
}

// Where the hero stood up to 10:00, each cell shaded by how many seconds were spent in it.
export function LaneHeatmap({
  player,
  map,
}: {
  player: PlayerMetrics;
  map: Block<MapImage>;
}): ReactElement | null {
  const block = player.lanePositions;
  if (!block.applies || !map.applies) return null;
  const { cells, samples } = block.value;
  const most = Math.max(1, ...cells.map((cell) => cell.count));
  return (
    <div className="lane-heatmap">
      <HelpHeading
        level={3}
        title={`Where ${player.heroName} stood until 10:00`}
        label="About this map"
        help={`One sample a second from before the horn to 10:00, ${number(samples)} in all, on OpenDota's map of patch ${map.value.patch}. The darker a square, the longer the hero stood there; the time at the fountain before the horn shows too.`}
      />
      <MapFrame
        map={map.value}
        label={`Where ${player.heroName} stood until 10:00`}
        className="heatmap-map"
      >
        {cells.map((cell) => {
          const { u, v } = mapPoint(cell.x, cell.y);
          return (
            // Two cells wide, so that neighbouring samples merge into a trail at this size.
            <rect
              key={`${cell.x}-${cell.y}`}
              x={u - 1}
              y={v - 1}
              width={2}
              height={2}
              className={`heat heat-${player.side}`}
              style={{ opacity: 0.35 + 0.65 * Math.sqrt(cell.count / most) }}
            />
          );
        })}
      </MapFrame>
    </div>
  );
}
