// The game modes OpenDota's game_mode constants mark balanced: true, without 0 (unknown).
// Read on 2026-12-07. Lanes and timings mean what they mean in a normal game only in these.
export const STANDARD_GAME_MODES: Readonly<Record<number, string>> = {
  1: 'all pick',
  2: 'captains mode',
  3: 'random draft',
  4: 'single draft',
  5: 'all random',
  12: 'least played',
  16: 'captains draft',
  17: 'balanced draft',
  22: 'ranked all pick',
};

const OTHER_GAME_MODES: Readonly<Record<number, string>> = {
  0: 'unknown',
  6: 'intro',
  7: 'diretide',
  8: 'reverse captains mode',
  9: 'greeviling',
  10: 'tutorial',
  11: 'mid only',
  13: 'limited heroes',
  14: 'compendium matchmaking',
  15: 'custom',
  18: 'ability draft',
  19: 'event',
  20: 'all random death match',
  21: '1v1 mid',
  23: 'turbo',
  24: 'mutation',
  25: 'coaches challenge',
};

export function gameModeName(id: number): string {
  return STANDARD_GAME_MODES[id] ?? OTHER_GAME_MODES[id] ?? `game mode ${id}`;
}

export function isStandardGameMode(id: number): boolean {
  return id in STANDARD_GAME_MODES;
}
