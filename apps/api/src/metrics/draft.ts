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

// Captains Mode: the stored matches list 24 entries whose order follows the mode's draft (7 bans,
// 2 picks, 3 bans, 6 picks, 4 bans, 2 picks), so the order is the order of the draft. Other modes
// list the picks first and the bans after, which is not when they happened.
const SEQUENCE_MODES = new Set([2]);

// The draft from picks_bans. It does not need a parse: Valve's match details carry it. It applies
// when the picks cover every hero played, each by its own side; a pick that was listed and not
// played (a repick, or a hero changed in the strategy time) is kept and marked.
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
    entries.push({
      order: entry.order,
      side,
      kind: entry.is_pick ? 'pick' : 'ban',
      heroId: entry.hero_id,
      heroName: heroName(constants, entry.hero_id),
      played: entry.is_pick && played.get(entry.hero_id) === side,
    });
  }
  const covered = entries.filter((entry) => entry.played).length;
  if (covered !== 10) {
    return notApplicable(`the draft lists ${covered} of the 10 heroes played`);
  }
  return applies({
    order: SEQUENCE_MODES.has(match.game_mode) ? 'sequence' : 'listed',
    entries,
  });
}
