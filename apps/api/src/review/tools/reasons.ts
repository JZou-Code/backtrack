// OpenDota's names for the reason codes in a parsed player's gold_reasons and xp_reasons. They are
// the names OpenDota's own site shows, read from odota/web, src/lang/en-US.json (master branch,
// 2026-12-08: the gold_reasons_N and xp_reasons_N strings). The dotaconstants repository and
// OpenDota's server code have no list of them. A code OpenDota does not name is shown as its
// number, not given a guessed name.
export const GOLD_REASONS: Readonly<Record<string, string>> = {
  '0': 'Other',
  '1': 'Death',
  '2': 'Buyback',
  '11': 'Building',
  '12': 'Hero',
  '13': 'Creep',
  '14': 'Neutrals',
  '15': 'Roshan',
  '17': 'Bounty Rune',
  '20': 'Ward',
};

export const XP_REASONS: Readonly<Record<string, string>> = {
  '0': 'Other',
  '1': 'Hero',
  '2': 'Creep',
  '3': 'Roshan',
};

export function reasonName(measure: 'gold' | 'xp', code: string): string {
  const names = measure === 'gold' ? GOLD_REASONS : XP_REASONS;
  return names[code] ?? `code ${code} (OpenDota gives it no name)`;
}
