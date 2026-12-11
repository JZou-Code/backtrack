import type { Side } from '@backtrack/shared';

// The draft board, in one of two layouts. Where the board has room it is laid out like a broadcast:
// one row per team, Radiant's above Dire's, the phases side by side in draft order, all in one row.
// Where it has not, it is laid out like the game's own draft screen: a column per team, Radiant's
// on the left, the phases one under another. In both every step is a tile of one size, ban or pick,
// with its step number on it, so the true order reads without staggering the tiles.

export interface DraftSlotInput {
  order: number;
  side: Side;
  kind: 'pick' | 'ban';
}

// A run of bans or of picks, with each side's steps in the order that side made them.
export interface DraftPhase {
  kind: 'pick' | 'ban';
  // Counts phases of the same kind from 1.
  number: number;
  radiant: DraftSlotInput[];
  dire: DraftSlotInput[];
}

export function draftPhases(entries: readonly DraftSlotInput[]): DraftPhase[] {
  const phases: DraftPhase[] = [];
  const counts: Record<'pick' | 'ban', number> = { pick: 0, ban: 0 };
  for (const entry of entries) {
    let phase = phases.at(-1);
    if (phase === undefined || phase.kind !== entry.kind) {
      counts[entry.kind] += 1;
      phase = { kind: entry.kind, number: counts[entry.kind], radiant: [], dire: [] };
      phases.push(phase);
    }
    phase[entry.side].push(entry);
  }
  return phases;
}

// The width a phase takes in the broadcast layout: as many tiles as the side with more steps in it.
export function phaseColumns(phase: DraftPhase): number {
  return Math.max(phase.radiant.length, phase.dire.length);
}

export const BROADCAST = {
  // The team labels' column.
  label: 64,
  // Space between two tiles of a phase.
  gap: 4,
  // Extra space between two phases, on top of the gap.
  phaseGap: 8,
  // The tile's width is as large as fits, between these. Below the least the game's layout is
  // used instead: under a narrower tile some hero names would break inside a word (nameSize).
  minTile: 62,
  maxTile: 112,
  // Nor is the broadcast layout used on a board narrower than this, however few the phases'
  // columns: the game's layout gives a tablet larger tiles with their names in full.
  minBoard: 880,
} as const;

// The size of the names under the tiles. Measured on all 127 hero names in the page's font: at
// these sizes each fits two lines under its tile without breaking inside a word.
export function nameSize(tile: number): string {
  if (tile >= 76) return '0.75rem';
  if (tile >= 68) return '0.6875rem';
  return '0.625rem';
}

export interface BroadcastPhase {
  kind: 'pick' | 'ban';
  number: number;
  // The phase's first column (a CSS grid line) and how many columns it takes.
  column: number;
  span: number;
}

export interface BroadcastSlot extends DraftSlotInput {
  column: number;
  // 1 for Radiant's row, 2 for Dire's.
  row: 1 | 2;
}

export interface BroadcastLayout {
  tile: number;
  // The CSS grid columns: the labels, each phase's tiles, and a spacer between phases.
  tracks: string;
  width: number;
  phases: BroadcastPhase[];
  slots: BroadcastSlot[];
}

// The broadcast layout of a draft in the available width, or null when it does not fit with tiles
// of at least BROADCAST.minTile.
export function broadcastLayout(
  entries: readonly DraftSlotInput[],
  available: number,
): BroadcastLayout | null {
  const phases = draftPhases(entries);
  if (phases.length === 0 || available < BROADCAST.minBoard) return null;
  const columns = phases.reduce((sum, phase) => sum + phaseColumns(phase), 0);
  const tracks = 1 + columns + (phases.length - 1);
  const fixed =
    BROADCAST.label + (tracks - 1) * BROADCAST.gap + (phases.length - 1) * BROADCAST.phaseGap;
  const tile = Math.min(BROADCAST.maxTile, Math.floor((available - fixed) / columns));
  if (tile < BROADCAST.minTile) return null;

  const placedPhases: BroadcastPhase[] = [];
  const slots: BroadcastSlot[] = [];
  const parts = [`${BROADCAST.label}px`];
  // Grid line 1 is before the labels' column, so the first phase starts at line 2.
  let line = 2;
  phases.forEach((phase, index) => {
    if (index > 0) {
      parts.push(`${BROADCAST.phaseGap}px`);
      line += 1;
    }
    const span = phaseColumns(phase);
    parts.push(`repeat(${span}, ${tile}px)`);
    placedPhases.push({ kind: phase.kind, number: phase.number, column: line, span });
    for (const [row, side] of [
      [1, phase.radiant],
      [2, phase.dire],
    ] as const) {
      side.forEach((entry, i) => slots.push({ ...entry, column: line + i, row }));
    }
    line += span;
  });
  slots.sort((a, b) => a.order - b.order);
  return {
    tile,
    tracks: parts.join(' '),
    width: fixed + columns * tile,
    phases: placedPhases,
    slots,
  };
}

// The game's layout: tiles in each team's column, with the name beside the picture.
export function columnTile(available: number): number {
  return available >= 600 ? 88 : 64;
}
