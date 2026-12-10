import { SEQUENCE_MODES } from '@backtrack/shared';
import { isRadiantPlayer, type OpenDotaMatch } from '../opendota/index.ts';
import { heroName, type GameConstants } from './game-constants.ts';
import {
  applies,
  notApplicable,
  type Block,
  type DraftEntry,
  type DraftMetrics,
  type Side,
} from './types.ts';

// Modes whose order is the order of the draft, checked on real matches (docs/metrics.md): Captains
// Mode (2), whose stored matches list 24 entries in the mode's structure (7 bans, 2 picks, 3 bans, 6
// picks, 4 bans, 2 picks), and Captains Draft (16), whose two matches checked list 6 bans
// alternating between the teams and then 10 picks in turns. Other modes list the picks first and the
// bans after, which is not when they happened. The set is SEQUENCE_MODES in the shared package, as the
// page also needs it.

// The draft from picks_bans. It does not need a parse: Valve's match details carry it. An ordered
// draft applies when its picks cover every hero played, each by its own side, as the board shows
// them all. Another mode's draft applies whenever OpenDota lists one: the page shows its bans, and a
// turbo match can list nine picks for ten heroes. A pick that was listed and not played (a repick,
// or a hero changed in the strategy time) is kept and marked.
export function draftMetrics(match: OpenDotaMatch, constants: GameConstants): Block<DraftMetrics> {
  const listed = match.picks_bans ?? [];
  if (listed.length === 0) return notApplicable('OpenDota lists no picks or bans for this match');
  if (match.players.length !== 10) {
    return notApplicable(`not a standard 5v5: ${match.players.length} players`);
  }
  const played = new Map<number, Side>(
    match.players.map((player) => [player.hero_id, isRadiantPlayer(player) ? 'radiant' : 'dire']),
  );
  const entries: DraftEntry[] = [];
  for (const entry of [...listed].sort((a, b) => a.order - b.order)) {
    if (entry.team !== 0 && entry.team !== 1) {
      return notApplicable(`a draft entry has team ${entry.team}, not 0 or 1`);
    }
    const side: Side = entry.team === 0 ? 'radiant' : 'dire';
    const sequence = SEQUENCE_MODES.has(match.game_mode);
    entries.push({
      order: entry.order,
      // Outside Captains Mode a ban is the whole match's: no side banned it.
      side: entry.is_pick || sequence ? side : null,
      kind: entry.is_pick ? 'pick' : 'ban',
      heroId: entry.hero_id,
      heroName: heroName(constants, entry.hero_id),
      played: entry.is_pick && played.get(entry.hero_id) === side,
    });
  }
  const covered = entries.filter((entry) => entry.played).length;
  if (SEQUENCE_MODES.has(match.game_mode) && covered !== 10) {
    return notApplicable(`the draft lists ${covered} of the 10 heroes played`);
  }
  return applies({
    order: SEQUENCE_MODES.has(match.game_mode) ? 'sequence' : 'listed',
    entries,
  });
}
