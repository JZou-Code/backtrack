import { isCiteOnly, type Evidence, type EvidenceKind, type TurningPoint } from '@backtrack/shared';

// The data-evidence tokens a reference can land on, best first. The page marks each target
// with its token: chart markers, scoreboard rows, lane pairs, position rows, radar rows, the
// player panel's items, deaths and benchmarks, and patch notes. A later token is a fallback, such
// as the scoreboard row for an item of a player the panel does not show.
export function evidenceTokens(evidence: Evidence): string[] {
  if (isCiteOnly(evidence)) return [];
  switch (evidence.kind) {
    case 'lead_range':
      return ['lead-range'];
    case 'teamfight':
      return [`fight-${evidence.index}`];
    case 'objective':
      return [`objective-${evidence.objective}-${evidence.side}-${evidence.time}`];
    case 'death':
      return [`death-${evidence.playerSlot}-${evidence.time}`, `row-${evidence.playerSlot}`];
    case 'item_purchase':
      return [`item-${evidence.playerSlot}-${evidence.itemKey}`, `row-${evidence.playerSlot}`];
    case 'lane_result':
      return [`lane-${evidence.playerSlot}`, `row-${evidence.playerSlot}`];
    case 'position_row':
      return [`position-${evidence.position}`];
    case 'benchmark':
      return [`benchmark-${evidence.playerSlot}-${evidence.stat}`, `row-${evidence.playerSlot}`];
    case 'radar_axis':
      return [`radar-${evidence.axis}`];
    case 'patch_note':
      return [`note-${evidence.noteId}`];
    case 'player_series':
      return [`series-${evidence.playerSlot}`, `row-${evidence.playerSlot}`];
    case 'draft':
      return [`draft-${evidence.order}`];
    case 'buyback':
      return [`buyback-${evidence.playerSlot}-${evidence.time}`, `row-${evidence.playerSlot}`];
    case 'pause':
      return [`pause-${evidence.time}`];
    // Cite-only: the page has nothing that shows these.
    case 'ward':
    case 'income':
    case 'damage':
    case 'game_value':
    case 'rune':
    case 'damage_taken':
    case 'actions':
      return [];
  }
}

// Where a chip leads, in words, for its accessible name.
export const EVIDENCE_PLACES: Record<EvidenceKind, string> = {
  lead_range: 'the lead chart',
  teamfight: 'the fight on the lead chart',
  objective: 'the event on the lead chart',
  death: 'the death on the player timeline',
  item_purchase: 'the item purchase',
  lane_result: 'the lane comparison',
  position_row: 'the position comparison',
  benchmark: 'the benchmark',
  radar_axis: 'the hero radar',
  patch_note: 'the patch note',
  player_series: "the player's gold and experience curve",
  ward: 'a ward from the replay',
  income: 'an income line from the replay',
  damage: 'a damage figure from the replay',
  game_value: 'a value from the patch constants',
  draft: 'the pick or ban in the draft',
  buyback: 'the buyback on the lead chart',
  pause: 'the pause on the lead chart',
  rune: 'a rune pickup from the replay',
  damage_taken: 'a damage taken figure from the replay',
  actions: 'the orders from the replay',
};

// The range on the lead chart a turning point covers, in seconds: at least a minute wide, so a
// moment still shows.
export function pointSpan(point: TurningPoint): { from: number; to: number } {
  const to = point.time.to ?? point.time.from;
  return to - point.time.from >= 60
    ? { from: point.time.from, to }
    : { from: point.time.from - 30, to: point.time.from + 30 };
}

// The slot the address names when the match has it; null when there is none, so the review asks
// which hero the reader was.
export function chosenSlot(param: string | null, slots: readonly number[]): number | null {
  if (param === null || !/^\d{1,3}$/.test(param)) return null;
  const slot = Number(param);
  return slots.includes(slot) ? slot : null;
}

// The evidence a chip jump should also show outside the DOM: a range band on the lead chart, and
// the radar showing the cited player.
export interface JumpView {
  range: { fromMinute: number; toMinute: number; series: 'net_worth' | 'xp' } | null;
  radarSlot: number | null;
}

export function jumpView(evidence: Evidence): JumpView {
  return {
    range:
      evidence.kind === 'lead_range'
        ? { fromMinute: evidence.fromMinute, toMinute: evidence.toMinute, series: evidence.series }
        : null,
    radarSlot: evidence.kind === 'radar_axis' ? evidence.playerSlot : null,
  };
}
