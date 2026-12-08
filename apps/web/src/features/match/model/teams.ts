import type { MatchView, Side } from '@backtrack/shared';

export function sideName(side: Side): string {
  return side === 'radiant' ? 'Radiant' : 'Dire';
}

export function otherSide(side: Side): Side {
  return side === 'radiant' ? 'dire' : 'radiant';
}

export function winningSide(match: Pick<MatchView, 'radiantWin'>): Side {
  return match.radiantWin ? 'radiant' : 'dire';
}
