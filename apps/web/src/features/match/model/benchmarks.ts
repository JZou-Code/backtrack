import type { Benchmark } from '@dota-postgame/shared';

// Shown in this order. deaths_per_min is left out: a higher share there means more deaths, so a
// longer bar would read the wrong way. denies_per_min is in the scoreboard already.
export const BENCHMARK_LABELS: readonly (readonly [string, string])[] = [
  ['gold_per_min', 'Gold per minute'],
  ['xp_per_min', 'XP per minute'],
  ['last_hits_per_min', 'Last hits per minute'],
  ['kills_per_min', 'Kills per minute'],
  ['assists_per_min', 'Assists per minute'],
  ['hero_damage_per_min', 'Hero damage per minute'],
  ['hero_healing_per_min', 'Healing per minute'],
  ['tower_damage', 'Tower damage'],
];

export interface BenchmarkRow {
  key: string;
  label: string;
  raw: number | null;
  pct: number | null;
}

export function benchmarkRows(values: Readonly<Record<string, Benchmark>>): BenchmarkRow[] {
  return BENCHMARK_LABELS.flatMap(([key, label]) => {
    const value = values[key];
    return value === undefined ? [] : [{ key, label, raw: value.raw, pct: value.pct }];
  });
}

// 375 as 375, 1234.5 as 1,235, 0.214 as 0.21.
export function benchmarkValue(raw: number | null): string {
  if (raw === null) return 'unknown';
  if (Math.abs(raw) >= 100) return Math.round(raw).toLocaleString('en-US');
  return String(Number(raw.toFixed(2)));
}
