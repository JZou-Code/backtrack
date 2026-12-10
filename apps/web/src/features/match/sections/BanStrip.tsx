import {
  SEQUENCE_MODES,
  type DraftEntry,
  type MatchMetrics,
  type MatchView,
} from '@backtrack/shared';
import { useId, useState, type ReactElement } from 'react';
import { Help } from '../../../components/index.ts';
import { GameImage, initials } from '../GameImage.tsx';
import { heroPortrait } from '../images.ts';

export const BANS_HELP =
  'Heroes banned for this match, closed to both teams. In all pick and ranked all pick the players nominate heroes before any pick and some of the nominations become bans. OpenDota lists a team beside each ban, but what that team means is not documented, so it is not shown.';

// Bans shown before the rest are folded behind a button.
export const BANS_SHOWN = 16;

// The thumbnail, well under the 88 pixel portraits of the picked heroes.
const THUMB_WIDTH = 40;
const THUMB_HEIGHT = 23;

// The bans the header shows: those of a match whose draft is not shown in order. A Captains Mode or
// Captains Draft match shows its bans on the draft board instead.
export function headerBans(metrics: MatchMetrics | null, match: MatchView): DraftEntry[] {
  if (metrics === null || SEQUENCE_MODES.has(match.gameMode.id)) return [];
  const block = metrics.draft;
  if (!block.applies || block.value.order === 'sequence') return [];
  return block.value.entries.filter((entry) => entry.kind === 'ban');
}

function BanThumb({
  entry,
  images,
}: {
  entry: DraftEntry;
  images: MatchView['images'];
}): ReactElement {
  return (
    <li
      className="ban-thumb"
      data-evidence={`draft-${entry.order}`}
      tabIndex={0}
      aria-label={`Banned: ${entry.heroName}`}
    >
      <span className="draft-picture">
        <GameImage
          src={heroPortrait(images, entry.heroId)}
          alt=""
          width={THUMB_WIDTH}
          height={THUMB_HEIGHT}
          fallback={initials(entry.heroName)}
        />
      </span>
      <span className="ban-thumb-name" aria-hidden="true">
        {entry.heroName}
      </span>
    </li>
  );
}

// One quiet line in the match header: a label, its help, and small struck-through thumbnails,
// folded past BANS_SHOWN. Nothing at all when the match lists no bans.
export function BanStrip({
  bans,
  images,
}: {
  bans: readonly DraftEntry[];
  images: MatchView['images'];
}): ReactElement | null {
  const labelId = useId();
  const [open, setOpen] = useState(false);
  if (bans.length === 0) return null;
  const shown = open ? bans : bans.slice(0, BANS_SHOWN);
  const hidden = bans.length - shown.length;
  return (
    <div className="ban-strip" role="group" aria-labelledby={labelId}>
      <span className="ban-strip-head">
        <span className="ban-strip-label" id={labelId}>
          Bans
        </span>
        <Help label="About the bans">{BANS_HELP}</Help>
      </span>
      <ul className="ban-strip-list" aria-label="Banned heroes">
        {shown.map((entry) => (
          <BanThumb key={entry.order} entry={entry} images={images} />
        ))}
        {/* In the list so it wraps with the thumbnails; not a list item for a screen reader. */}
        {bans.length > BANS_SHOWN ? (
          <li role="none" className="ban-more">
            <button
              type="button"
              className="text-button ban-toggle"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? 'Show fewer' : `+${hidden} more`}
            </button>
          </li>
        ) : null}
      </ul>
    </div>
  );
}
