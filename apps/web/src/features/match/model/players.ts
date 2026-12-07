import type { MatchView } from '@dota-postgame/shared';
import { winningSide } from './teams.ts';

// The winning side's player with the highest net worth; the lower slot on a tie.
export function defaultPlayerSlot(match: MatchView): number | null {
  const side = winningSide(match);
  const best = match.players
    .filter((player) => player.side === side)
    .sort((a, b) => b.netWorth - a.netWorth || a.playerSlot - b.playerSlot)[0];
  return best?.playerSlot ?? null;
}

// The slot named in the address when the match has it, otherwise the default.
export function chooseSlot(param: string | null, match: MatchView): number | null {
  if (param !== null && /^\d{1,3}$/.test(param)) {
    const slot = Number(param);
    if (match.players.some((player) => player.playerSlot === slot)) return slot;
  }
  return defaultPlayerSlot(match);
}
