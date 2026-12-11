import {
  SEQUENCE_MODES,
  type DraftEntry,
  type MatchMetrics,
  type MatchView,
  type Side,
} from '@backtrack/shared';
import { useMemo, useRef, type CSSProperties, type ReactElement } from 'react';
import { HelpHeading } from '../../../components/index.ts';
import {
  broadcastLayout,
  columnTile,
  nameSize,
  draftPhases,
  type BroadcastLayout,
  type DraftPhase,
} from '../charts/draftLayout.ts';
import { useWidth } from '../charts/useWidth.ts';
import { clock } from '../format.ts';
import { GameImage, initials } from '../GameImage.tsx';
import { heroPortrait } from '../images.ts';
import { duration, sideName } from '../model/index.ts';

const SEQUENCE_HELP =
  "The draft in the order it was made, as OpenDota lists it for Captains Mode and Captains Draft: each side's bans and picks in turn, Radiant's on the first row (or in the left column) and Dire's on the second (or in the right column). The number on each hero is its step. Bans are grey and struck through.";

const SIDES: readonly Side[] = ['radiant', 'dire'];

function pictureHeight(width: number): number {
  return Math.round((width * 9) / 16);
}

interface StepInfo {
  entry: DraftEntry;
  step: number;
  name: string;
}

function steps(entries: readonly DraftEntry[]): StepInfo[] {
  return entries.map((entry) => {
    const step = entry.order + 1;
    const side = entry.side === null ? '' : `${sideName(entry.side)} `;
    const what = entry.kind === 'ban' ? 'ban' : entry.played ? 'pick' : 'pick, not played';
    return { entry, step, name: `Step ${step}, ${side}${what}: ${entry.heroName}` };
  });
}

function phaseName(phase: { kind: 'pick' | 'ban'; number: number }): string {
  return `${phase.kind === 'ban' ? 'Bans' : 'Picks'} ${phase.number}`;
}

// One step: its picture with the step number on it, and the hero's name. Where it sits is the
// layout's business, given in style.
function DraftStep({
  info,
  tile,
  style,
  images,
}: {
  info: StepInfo;
  tile: number;
  style: CSSProperties;
  images: MatchView['images'];
}): ReactElement {
  const { entry } = info;
  const notPlayed = entry.kind === 'pick' && !entry.played;
  return (
    <li
      className={`draft-step draft-${entry.kind} draft-${entry.side ?? 'radiant'}${notPlayed ? ' draft-unplayed' : ''}`}
      style={style}
      data-evidence={`draft-${entry.order}`}
      tabIndex={0}
      aria-label={info.name}
      // The browser's own focus scroll can leave a step partly out of view.
      onFocus={(event) =>
        event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      }
    >
      <span className="draft-tile" style={{ width: tile }}>
        <span className="draft-picture">
          <GameImage
            src={heroPortrait(images, entry.heroId)}
            alt=""
            width={tile}
            height={pictureHeight(tile)}
            fallback={initials(entry.heroName)}
          />
        </span>
        <span className="draft-number" aria-hidden="true">
          {info.step}
        </span>
      </span>
      <span className="draft-name" aria-hidden="true">
        {entry.heroName}
        {notPlayed ? ', not played' : ''}
      </span>
    </li>
  );
}

function TeamLabel({ side, style }: { side: Side; style?: CSSProperties }): ReactElement {
  return (
    <span className={`draft-team draft-team-${side}`} style={style} aria-hidden="true">
      <span className={`swatch swatch-${side}`} />
      {sideName(side)}
    </span>
  );
}

// Like a broadcast: a row per team, the phases side by side, each side's steps in a phase in the
// order it made them. A phase is as wide as the side with more steps in it.
function BroadcastBoard({
  layout,
  infos,
  images,
}: {
  layout: BroadcastLayout;
  infos: ReadonlyMap<number, StepInfo>;
  images: MatchView['images'];
}): ReactElement {
  return (
    <div
      className="draft-board draft-board-wide"
      style={
        {
          gridTemplateColumns: layout.tracks,
          '--draft-name-size': nameSize(layout.tile),
        } as CSSProperties
      }
    >
      {layout.phases.map((phase) => (
        <div
          key={phaseName(phase)}
          className={`draft-phase draft-phase-${phase.kind}`}
          style={{ gridColumn: `${phase.column} / span ${phase.span}` }}
          aria-hidden="true"
        >
          <span className="draft-phase-label">{phaseName(phase)}</span>
        </div>
      ))}
      {SIDES.map((side, index) => (
        // As tall as a picture, so the label is centred beside the team's tiles.
        <TeamLabel
          key={side}
          side={side}
          style={{ gridRow: index + 2, height: pictureHeight(layout.tile) }}
        />
      ))}
      <ol className="draft-steps" aria-label={`Steps 1 to ${infos.size}`}>
        {layout.slots.map((slot) => {
          const info = infos.get(slot.order);
          return info === undefined ? null : (
            <DraftStep
              key={slot.order}
              info={info}
              tile={layout.tile}
              style={{ gridColumn: slot.column, gridRow: slot.row }}
              images={images}
            />
          );
        })}
      </ol>
    </div>
  );
}

// Like the game's draft screen: a column per team, Radiant's on the left, and the phases one under
// another, each side's steps in a phase stacked in the order it made them.
function ColumnBoard({
  phases,
  infos,
  tile,
  images,
}: {
  phases: readonly DraftPhase[];
  infos: ReadonlyMap<number, StepInfo>;
  tile: number;
  images: MatchView['images'];
}): ReactElement {
  return (
    <div className="draft-board draft-board-tall">
      <div className="draft-teams">
        {SIDES.map((side) => (
          <TeamLabel key={side} side={side} />
        ))}
      </div>
      {phases.map((phase) => {
        // In draft order, so the keyboard goes step by step; the grid puts each in its column.
        const ordered = [...phase.radiant, ...phase.dire].sort((a, b) => a.order - b.order);
        const first = ordered[0]?.order ?? 0;
        const last = ordered.at(-1)?.order ?? 0;
        return (
          <div key={phaseName(phase)} className={`draft-band draft-phase-${phase.kind}`}>
            <span className="draft-phase-label" aria-hidden="true">
              {phaseName(phase)}
            </span>
            <ol
              className="draft-steps"
              aria-label={`${phaseName(phase)}: steps ${first + 1} to ${last + 1}`}
            >
              {ordered.map((slot) => {
                const info = infos.get(slot.order);
                const row = phase[slot.side].indexOf(slot) + 1;
                return info === undefined ? null : (
                  <DraftStep
                    key={slot.order}
                    info={info}
                    tile={tile}
                    style={{ gridColumn: slot.side === 'radiant' ? 1 : 2, gridRow: row }}
                    images={images}
                  />
                );
              })}
            </ol>
          </div>
        );
      })}
    </div>
  );
}

function SequenceBoard({
  entries,
  images,
}: {
  entries: readonly DraftEntry[];
  images: MatchView['images'];
}): ReactElement {
  const frame = useRef<HTMLDivElement>(null);
  // The phase blocks reach 4 pixels past the tiles on either side.
  const available = useWidth(frame, 1200) - 8;
  const infos = useMemo(
    () => new Map(steps(entries).map((info) => [info.entry.order, info])),
    [entries],
  );
  const slots = useMemo(
    () =>
      entries.map((entry) => ({
        order: entry.order,
        side: entry.side ?? 'radiant',
        kind: entry.kind,
      })),
    [entries],
  );
  const wide = useMemo(() => broadcastLayout(slots, available), [slots, available]);
  const phases = useMemo(() => draftPhases(slots), [slots]);
  return (
    <div className="draft-frame" ref={frame} role="group" aria-label="The draft in order">
      {wide === null ? (
        <ColumnBoard phases={phases} infos={infos} tile={columnTile(available)} images={images} />
      ) : (
        <BroadcastBoard layout={wide} infos={infos} images={images} />
      )}
    </div>
  );
}

// The draft section, for Captains Mode and Captains Draft only: other modes list their picks in an
// order that is not known to be the order they were made in, so the header shows their bans and
// each team's heroes instead.
export function Draft({
  metrics,
  match,
}: {
  metrics: MatchMetrics;
  match: MatchView;
}): ReactElement | null {
  if (!SEQUENCE_MODES.has(match.gameMode.id)) return null;
  const block = metrics.draft;
  if (!block.applies) {
    return (
      <section className="section draft" aria-labelledby="draft-heading">
        <h2 id="draft-heading">Draft</h2>
        <p className="reason">Not available: {block.reason}.</p>
      </section>
    );
  }
  if (block.value.order !== 'sequence') return null;
  return (
    <section className="section draft" aria-labelledby="draft-heading">
      <HelpHeading
        level={2}
        id="draft-heading"
        title="Draft"
        label="About the draft"
        help={SEQUENCE_HELP}
      />
      <SequenceBoard entries={block.value.entries} images={match.images} />
    </section>
  );
}

// Notes on pauses and disconnects worth knowing about: a minute or more of pauses in all, or a
// player away for a minute or more of game time. Nothing when neither happened.
export const PAUSE_NOTE_SECONDS = 60;
export const DISCONNECT_NOTE_SECONDS = 60;

export function gameNotes(metrics: MatchMetrics): string[] {
  const notes: string[] = [];
  if (metrics.pauses.applies && metrics.pauses.value.totalSeconds >= PAUSE_NOTE_SECONDS) {
    const { pauses, totalSeconds } = metrics.pauses.value;
    const longest = pauses.reduce((a, b) => (b.seconds > a.seconds ? b : a));
    notes.push(
      pauses.length === 1
        ? `The game was paused once, for ${duration(longest.seconds)} at ${clock(longest.time)}.`
        : `The game was paused ${pauses.length} times, ${duration(totalSeconds)} in all; the longest was ${duration(longest.seconds)} at ${clock(longest.time)}.`,
    );
  }
  for (const player of metrics.players) {
    if (!player.connection.applies) continue;
    const { disconnects, secondsDisconnected } = player.connection.value;
    if (secondsDisconnected < DISCONNECT_NOTE_SECONDS) continue;
    const first = disconnects.find((d) => (d.to ?? Infinity) > 0);
    const left = disconnects.some((d) => d.to === null);
    notes.push(
      `${player.heroName} (${sideName(player.side)}) was disconnected for ${duration(secondsDisconnected)} of game time${first === undefined ? '' : `, first at ${clock(Math.max(0, first.from))}`}${left ? ', and had not reconnected when the game ended' : ''}.`,
    );
  }
  return notes;
}

export function GameNotes({ metrics }: { metrics: MatchMetrics }): ReactElement | null {
  const notes = gameNotes(metrics);
  if (notes.length === 0) return null;
  return (
    <ul className="game-notes" aria-label="Pauses and disconnects">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}
