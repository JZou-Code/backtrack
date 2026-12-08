import type { DraftEntry, MatchMetrics, MatchView, Side } from '@backtrack/shared';
import type { ReactElement } from 'react';
import { HelpHeading } from '../../../components/index.ts';
import { clock } from '../format.ts';
import { GameImage, initials } from '../GameImage.tsx';
import { heroIcon } from '../images.ts';
import { duration, sideName } from '../model/index.ts';

const SEQUENCE_HELP =
  'Captains Mode: the numbers are the order of the draft, the bans and picks of both sides together, as OpenDota lists it.';
const LISTED_HELP =
  'OpenDota lists the picks in order and the bans after them. In ranked all pick the bans come from a vote before any pick, so they have no number here. A pick marked not played was picked and then changed.';

// The number shown on an entry: its draft step in Captains Mode, its place among the picks
// otherwise, none on a listed ban.
function stepOf(
  entry: DraftEntry,
  entries: readonly DraftEntry[],
  sequence: boolean,
): number | null {
  if (sequence) return entry.order + 1;
  if (entry.kind === 'ban') return null;
  return entries.filter((e) => e.kind === 'pick' && e.order <= entry.order).length;
}

function Entry({
  entry,
  step,
  images,
}: {
  entry: DraftEntry;
  step: number | null;
  images: MatchView['images'];
}): ReactElement {
  const notPlayed = entry.kind === 'pick' && !entry.played;
  const what = entry.kind === 'ban' ? 'banned' : notPlayed ? 'picked, not played' : 'picked';
  return (
    <li
      className={`draft-entry draft-${entry.kind}${notPlayed ? ' draft-unplayed' : ''}`}
      data-evidence={`draft-${entry.order}`}
      tabIndex={-1}
    >
      <span className="draft-icon">
        <GameImage
          src={heroIcon(images, entry.heroId)}
          alt=""
          width={28}
          height={28}
          fallback={initials(entry.heroName)}
        />
      </span>
      {step === null ? null : (
        <span className="draft-step" aria-hidden="true">
          {step}
        </span>
      )}
      <span className="visually-hidden">
        {step === null ? '' : `${step}. `}
        {entry.heroName}, {what}
      </span>
    </li>
  );
}

function SideRow({
  side,
  entries,
  sequence,
  images,
}: {
  side: Side;
  entries: readonly DraftEntry[];
  sequence: boolean;
  images: MatchView['images'];
}): ReactElement {
  const own = entries.filter((entry) => entry.side === side);
  const group = (kind: DraftEntry['kind']) => own.filter((entry) => entry.kind === kind);
  return (
    <div className={`draft-side draft-side-${side}`}>
      <p className="draft-side-name">
        <span className={`swatch swatch-${side}`} aria-hidden="true" />
        {sideName(side)}
      </p>
      {(['ban', 'pick'] as const).map((kind) =>
        group(kind).length === 0 ? null : (
          <div key={kind} className="draft-group">
            <p className="draft-group-name">{kind === 'ban' ? 'Bans' : 'Picks'}</p>
            <ol
              className="draft-entries"
              aria-label={`${sideName(side)} ${kind === 'ban' ? 'bans' : 'picks'}`}
            >
              {group(kind).map((entry) => (
                <Entry
                  key={entry.order}
                  entry={entry}
                  step={stepOf(entry, entries, sequence)}
                  images={images}
                />
              ))}
            </ol>
          </div>
        ),
      )}
    </div>
  );
}

export function Draft({
  metrics,
  match,
}: {
  metrics: MatchMetrics;
  match: MatchView;
}): ReactElement {
  const block = metrics.draft;
  if (!block.applies) {
    return (
      <section className="section draft" aria-labelledby="draft-heading">
        <h2 id="draft-heading">Draft</h2>
        <p className="reason">Not available: {block.reason}.</p>
      </section>
    );
  }
  const sequence = block.value.order === 'sequence';
  return (
    <section className="section draft" aria-labelledby="draft-heading">
      <HelpHeading
        level={2}
        id="draft-heading"
        title="Draft"
        label="About the draft"
        help={sequence ? SEQUENCE_HELP : LISTED_HELP}
      />
      <div className="draft-sides">
        {(['radiant', 'dire'] as const).map((side) => (
          <SideRow
            key={side}
            side={side}
            entries={block.value.entries}
            sequence={sequence}
            images={match.images}
          />
        ))}
      </div>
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
