import { describe, expect, it } from 'vitest';
import {
  BROADCAST,
  broadcastLayout,
  columnTile,
  draftPhases,
  nameSize,
  phaseColumns,
  type DraftSlotInput,
} from './draftLayout.ts';

const ban = (order: number, side: 'radiant' | 'dire'): DraftSlotInput => ({
  order,
  side,
  kind: 'ban',
});
const pick = (order: number, side: 'radiant' | 'dire'): DraftSlotInput => ({
  order,
  side,
  kind: 'pick',
});

// The Captains Mode draft of 9124853730: 7 bans, 2 picks, 3 bans, 6 picks, 4 bans, 2 picks.
const CAPTAINS: DraftSlotInput[] = [
  ban(0, 'radiant'),
  ban(1, 'radiant'),
  ban(2, 'dire'),
  ban(3, 'dire'),
  ban(4, 'radiant'),
  ban(5, 'dire'),
  ban(6, 'dire'),
  pick(7, 'radiant'),
  pick(8, 'dire'),
  ban(9, 'radiant'),
  ban(10, 'radiant'),
  ban(11, 'dire'),
  pick(12, 'dire'),
  pick(13, 'radiant'),
  pick(14, 'radiant'),
  pick(15, 'dire'),
  pick(16, 'dire'),
  pick(17, 'radiant'),
  ban(18, 'radiant'),
  ban(19, 'dire'),
  ban(20, 'radiant'),
  ban(21, 'dire'),
  pick(22, 'radiant'),
  pick(23, 'dire'),
];

// The Captains Draft order of the two matches checked: 6 bans alternating from Dire, then 10 picks
// in turns of 1, 2, 2, 2, 2, 1.
const CAPTAINS_DRAFT: DraftSlotInput[] = [
  ...(['dire', 'radiant', 'dire', 'radiant', 'dire', 'radiant'] as const).map((side, i) =>
    ban(i, side),
  ),
  ...(
    [
      'dire',
      'radiant',
      'radiant',
      'dire',
      'dire',
      'radiant',
      'radiant',
      'dire',
      'dire',
      'radiant',
    ] as const
  ).map((side, i) => pick(6 + i, side)),
];

const orders = (slots: readonly DraftSlotInput[]) => slots.map((slot) => slot.order);

describe('draftPhases', () => {
  it("splits a Captains Mode draft into its six phases, each side's steps in its own order", () => {
    const phases = draftPhases(CAPTAINS);

    expect(phases.map((p) => `${p.kind} ${p.number}`)).toEqual([
      'ban 1',
      'pick 1',
      'ban 2',
      'pick 2',
      'ban 3',
      'pick 3',
    ]);
    expect(orders(phases[0]?.radiant ?? [])).toEqual([0, 1, 4]);
    expect(orders(phases[0]?.dire ?? [])).toEqual([2, 3, 5, 6]);
    expect(phases.map(phaseColumns)).toEqual([4, 1, 2, 3, 2, 1]);
  });

  it('gives a Captains Draft two phases of 3 and 5 columns', () => {
    expect(draftPhases(CAPTAINS_DRAFT).map(phaseColumns)).toEqual([3, 5]);
  });
});

describe('broadcastLayout', () => {
  it('puts a Captains Mode draft in one row of 13 columns at the width of the page', () => {
    const layout = broadcastLayout(CAPTAINS, 1232);

    expect(layout?.tile).toBeGreaterThanOrEqual(80);
    expect(layout?.width).toBeLessThanOrEqual(1232);
    expect(layout?.phases.map((p) => [p.column, p.span])).toEqual([
      [2, 4],
      [7, 1],
      [9, 2],
      [12, 3],
      [16, 2],
      [19, 1],
    ]);
  });

  it('gives each side a row, its steps left to right in a phase in the order it made them', () => {
    const slots = broadcastLayout(CAPTAINS, 1232)?.slots ?? [];
    const at = (order: number) => slots.find((slot) => slot.order === order);

    expect(orders(slots)).toEqual(orders(CAPTAINS));
    for (const slot of slots) expect(slot.row).toBe(slot.side === 'radiant' ? 1 : 2);
    // Bans 1: Radiant 1, 2 and 5 in the first three columns, the fourth left empty; Dire 3, 4, 6, 7.
    expect([0, 1, 4].map((order) => at(order)?.column)).toEqual([2, 3, 4]);
    expect([2, 3, 5, 6].map((order) => at(order)?.column)).toEqual([2, 3, 4, 5]);
    // Picks 2: Dire picks first, in steps 13, 16 and 17.
    expect([12, 15, 16].map((order) => at(order)?.column)).toEqual([12, 13, 14]);
  });

  it('gives a Captains Draft tiles up to the largest size', () => {
    expect(broadcastLayout(CAPTAINS_DRAFT, 1232)?.tile).toBe(BROADCAST.maxTile);
  });

  it('keeps a Captains Mode draft in one row on a 1024 pixel screen, its board 984 wide', () => {
    expect(broadcastLayout(CAPTAINS, 984)?.tile).toBe(62);
  });

  it('leaves the broadcast layout when its tiles would be too small or the board too narrow', () => {
    // 13 tiles of 62 and what is around them take 982 pixels.
    expect(broadcastLayout(CAPTAINS, 982)?.tile).toBe(BROADCAST.minTile);
    expect(broadcastLayout(CAPTAINS, 981)).toBeNull();
    // Captains Draft's 8 columns fit far narrower; the board's floor decides it.
    expect(broadcastLayout(CAPTAINS_DRAFT, BROADCAST.minBoard)?.tile).toBe(96);
    expect(broadcastLayout(CAPTAINS_DRAFT, BROADCAST.minBoard - 1)).toBeNull();
    expect(broadcastLayout([], 1232)).toBeNull();
  });
});

describe('nameSize', () => {
  it('makes the names under narrower tiles smaller', () => {
    expect([112, 76, 75, 68, 67, 62].map(nameSize)).toEqual([
      '0.75rem',
      '0.75rem',
      '0.6875rem',
      '0.6875rem',
      '0.625rem',
      '0.625rem',
    ]);
  });
});

describe('columnTile', () => {
  it('is larger on a tablet than on a phone', () => {
    expect(columnTile(728)).toBe(88);
    expect(columnTile(350)).toBe(64);
  });
});
