import { HelpHeading } from '../../../components/index.ts';
import type {
  MatchView,
  PatchChanges,
  PatchNoteView,
  PlayerMetrics,
  Side,
} from '@backtrack/shared';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { getPatchChanges, useApi, type Loaded } from '../../../api/index.ts';
import { groupByEntity, noNotesReason, NoteList, patchRange } from '../../patches/index.ts';
import { GameImage, initials } from '../GameImage.tsx';
import { heroIcon, itemImage } from '../images.ts';
import { sideName } from '../model/index.ts';

// Loads the patch notes once the match is stored and its job has ended.
export function usePatchChanges(matchId: number, ready: boolean): Loaded<PatchChanges> {
  return useApi(ready ? `patch-changes:${matchId}` : null, (options) =>
    getPatchChanges(matchId, options),
  );
}

interface ByPatch {
  patchNumber: string;
  notes: PatchNoteView[];
}

// The notes that pass the filter, kept per patch, newest patch first; patches with none left out.
function notesByPatch(changes: PatchChanges, keep: (note: PatchNoteView) => boolean): ByPatch[] {
  return changes.patches
    .map((patch) => ({ patchNumber: patch.patchNumber, notes: patch.notes.filter(keep) }))
    .filter((patch) => patch.notes.length > 0);
}

function countsText(byPatch: readonly ByPatch[]): string {
  return [...byPatch]
    .reverse()
    .map((patch) => `${patch.notes.length} in ${patch.patchNumber}`)
    .join(', ');
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// The notes of one hero or item, per patch, newest first.
function PatchedNotes({ byPatch }: { byPatch: readonly ByPatch[] }): ReactElement {
  return (
    <div className="patched">
      {byPatch.map((patch) => (
        <div key={patch.patchNumber} className="patched-patch">
          <h5>
            <Link to={`/patches/${patch.patchNumber}`}>{patch.patchNumber}</Link>
          </h5>
          <NoteList notes={patch.notes} />
        </div>
      ))}
    </div>
  );
}

function Expandable({
  icon,
  name,
  byPatch,
  range,
}: {
  icon: ReactElement;
  name: string;
  byPatch: readonly ByPatch[];
  range: string;
}): ReactElement {
  const total = byPatch.reduce((sum, patch) => sum + patch.notes.length, 0);
  if (total === 0) {
    return (
      <div className="changes-row changes-none">
        {icon}
        <span className="changes-name">{name}</span>
        <span className="changes-count">No changes in {range}</span>
      </div>
    );
  }
  return (
    <details className="changes-row">
      <summary>
        {icon}
        <span className="changes-name">
          {name}
          <span className="changes-patches">{countsText(byPatch)}</span>
        </span>
        <span className="changes-count">{plural(total, 'note')}</span>
      </summary>
      <PatchedNotes byPatch={byPatch} />
    </details>
  );
}

function PatchList({ changes }: { changes: PatchChanges }): ReactElement {
  return (
    <ul className="patch-chips" aria-label="Patches in force">
      {changes.patches.map((patch) => (
        <li key={patch.patchNumber}>
          <Link to={`/patches/${patch.patchNumber}`}>{patch.patchNumber}</Link>
          <span>
            {patch.notesStatus === 'not_found'
              ? 'separate page'
              : `${plural(patch.noteCount, 'note')} here`}
          </span>
        </li>
      ))}
    </ul>
  );
}

function halves<T>(list: readonly T[]): [T[], T[]] {
  const middle = Math.ceil(list.length / 2);
  return [list.slice(0, middle), list.slice(middle)];
}

function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

export function PatchChangesSection({
  match,
  loaded,
}: {
  match: MatchView;
  loaded: Loaded<PatchChanges>;
}): ReactElement {
  return (
    <section className="section patch-changes" aria-labelledby="patch-changes-heading">
      <HelpHeading
        level={2}
        id="patch-changes-heading"
        title="Patch changes"
        label="About the patch changes"
        help={patchChangesHelp(loaded)}
      />
      <PatchChangesBody match={match} loaded={loaded} />
    </section>
  );
}

// What the section holds, behind its help: the range is known once the changes are loaded.
function patchChangesHelp(loaded: Loaded<PatchChanges>): string {
  const base =
    "Valve's notes on the heroes and items of this match. They say what changed in the game, not how it played out in this match.";
  if (loaded.status !== 'ok' || loaded.data.patches.length === 0) return base;
  const changes = loaded.data;
  return `Valve's notes on the heroes and items of this match from ${patchRange(changes)}: every patch of version ${changes.version} up to ${changes.patchNumber}, the patch this match was played on. They say what changed in the game, not how it played out in this match.`;
}

function PatchChangesBody({
  match,
  loaded,
}: {
  match: MatchView;
  loaded: Loaded<PatchChanges>;
}): ReactElement {
  if (loaded.status === 'idle' || loaded.status === 'loading') {
    return <p className="loading">Loading the patch notes for this match.</p>;
  }
  if (loaded.status === 'error') {
    return <p className="load-problem">The patch notes could not be loaded.</p>;
  }
  const changes = loaded.data;
  if (changes.patches.length === 0) {
    return <p className="section-note">{sentence(changes.reason ?? 'no patch notes apply')}</p>;
  }
  const range = patchRange(changes);
  const missing = changes.patches.filter((patch) => patch.notesStatus !== 'loaded');
  const itemGroups = groupByEntity(
    changes.patches.flatMap((patch) => patch.notes).filter((note) => note.entityType !== 'hero'),
  );
  const itemIds = [...new Set(itemGroups.map((group) => group.entityId))];
  // One row per item, by name, split into two columns that open on their own.
  const uniqueItems = itemGroups
    .filter((group, index) => itemGroups.findIndex((g) => g.entityId === group.entityId) === index)
    .sort((a, b) => (a.entityName ?? '').localeCompare(b.entityName ?? ''));
  const unchangedItems = changes.itemIds.length - itemIds.length;
  return (
    <>
      <PatchList changes={changes} />
      {missing.map((patch) => (
        <p key={patch.patchNumber} className="section-note">
          {noNotesReason(patch)}
        </p>
      ))}
      <div className="changes-sides">
        {(['radiant', 'dire'] as Side[]).map((side) => (
          <div key={side} className="changes-side">
            <h3>
              <span className={`swatch swatch-${side}`} aria-hidden="true" />
              {sideName(side)} heroes
            </h3>
            {match.players
              .filter((player) => player.side === side)
              .map((player) => (
                <Expandable
                  key={player.playerSlot}
                  icon={
                    <GameImage
                      src={heroIcon(match.images, player.heroId)}
                      alt=""
                      width={24}
                      height={24}
                      fallback={initials(player.heroName)}
                    />
                  }
                  name={player.heroName}
                  byPatch={notesByPatch(
                    changes,
                    (note) => note.entityType === 'hero' && note.entityId === player.heroId,
                  )}
                  range={range}
                />
              ))}
          </div>
        ))}
      </div>
      <div className="changes-items">
        <h3>Items in this match</h3>
        {itemIds.length === 0 ? (
          <p className="section-note">No item in this match changed in {range}.</p>
        ) : (
          <div className="changes-item-list">
            {halves(uniqueItems).map((half, column) => (
              <div key={column} className="changes-item-column">
                {half.map((group) => (
                  <Expandable
                    key={group.key}
                    icon={
                      <GameImage
                        src={itemImage(match.images, group.entityKey)}
                        alt=""
                        width={33}
                        height={24}
                        fallback={initials(group.entityName ?? 'item')}
                      />
                    }
                    name={group.entityName ?? `Item ${group.entityId ?? ''}`}
                    byPatch={notesByPatch(
                      changes,
                      (note) => note.entityType !== 'hero' && note.entityId === group.entityId,
                    )}
                    range={range}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
        {unchangedItems > 0 ? (
          <p className="section-note">
            {plural(unchangedItems, 'other item')} in this match did not change in {range}.
          </p>
        ) : null}
      </div>
    </>
  );
}

// The selected player's hero and items, for the player panel.
export function PlayerPatchNotes({
  match,
  player,
  loaded,
}: {
  match: MatchView;
  player: PlayerMetrics;
  loaded: Loaded<PatchChanges>;
}): ReactElement | null {
  if (loaded.status !== 'ok' || loaded.data.patches.length === 0) return null;
  const changes = loaded.data;
  const view = match.players.find((p) => p.playerSlot === player.playerSlot);
  const keys = new Set<string>();
  for (const item of [...(view?.items ?? []), view?.neutralItem ?? null]) {
    if (item?.key !== null && item?.key !== undefined) keys.add(item.key);
  }
  if (player.itemTimings.applies)
    for (const item of player.itemTimings.value.items) keys.add(item.key);
  const range = patchRange(changes);
  const byPatch = notesByPatch(
    changes,
    (note) =>
      (note.entityType === 'hero' && note.entityId === player.heroId) ||
      (note.entityType !== 'hero' && note.entityKey !== null && keys.has(note.entityKey)),
  );
  return (
    <div className="player-patches">
      <h3>
        Changes to {player.heroName} and {player.heroName}&apos;s items in {range}
      </h3>
      {byPatch.length === 0 ? (
        <p className="section-note">None of them changed in {range}.</p>
      ) : (
        byPatch.map((patch) => (
          <div key={patch.patchNumber} className="patched-patch">
            <h4>
              <Link to={`/patches/${patch.patchNumber}`}>{patch.patchNumber}</Link>
            </h4>
            {groupByEntity(patch.notes).map((group) => (
              <div key={group.key} className="patched-entity">
                <p className="patched-item">
                  {group.entityType === 'hero' ? (
                    <GameImage
                      src={heroIcon(match.images, player.heroId)}
                      alt=""
                      width={16}
                      height={16}
                      fallback={initials(player.heroName)}
                    />
                  ) : (
                    <GameImage
                      src={itemImage(match.images, group.entityKey)}
                      alt=""
                      width={22}
                      height={16}
                      fallback={initials(group.entityName ?? 'item')}
                    />
                  )}
                  {group.entityType === 'hero'
                    ? player.heroName
                    : (group.entityName ?? `Item ${group.entityId ?? ''}`)}
                </p>
                <NoteList notes={group.notes} />
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
}
