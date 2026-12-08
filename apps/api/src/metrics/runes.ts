import type { OpenDotaPlayer } from '../opendota/index.ts';
import { applies, notApplicable, type Block, type RuneMetrics } from './types.ts';

// The rune types as OpenDota names them (odota/web src/lang/en-US.json, rune_0 to rune_9, read
// 2026-12-08). The parser takes the code from the rune pickup chat event. docs/data-sources.md
// says how the names were checked against spawn times.
export const RUNE_NAMES: Readonly<Record<number, string>> = {
  0: 'Double Damage',
  1: 'Haste',
  2: 'Illusion',
  3: 'Invisibility',
  4: 'Regeneration',
  5: 'Bounty',
  6: 'Arcane',
  7: 'Water',
  8: 'Wisdom',
  9: 'Shield',
};

// The runes a player picked up, from runes_log. A bottled rune is a different chat event the
// parser does not record, so it is missing.
export function runeMetrics(player: OpenDotaPlayer): Block<RuneMetrics> {
  const log = player.runes_log;
  if (log === null || log === undefined) return notApplicable('the parse holds no rune log');
  return applies({
    pickups: log
      .map((entry) => {
        const code = Number(entry.key);
        return { time: entry.time, code, name: RUNE_NAMES[code] ?? null };
      })
      .sort((a, b) => a.time - b.time || a.code - b.code),
  });
}
