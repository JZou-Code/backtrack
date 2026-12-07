import { applies, notApplicable, type Block } from './types.ts';

// Index n of a per-minute series is n:00 of game time.
export function atMinute(
  series: readonly number[] | null | undefined,
  minute: number,
): number | null {
  return series?.[minute] ?? null;
}

export function shortMatchReason(minute: number): string {
  return `the match ended before ${minute}:00`;
}

export function missingSeries(
  series: Readonly<Record<string, readonly number[] | null | undefined>>,
): string | null {
  const missing = Object.entries(series)
    .filter(([, values]) => values === null || values === undefined)
    .map(([name]) => name);
  return missing.length === 0 ? null : `series missing: ${missing.join(', ')}`;
}

// Values at a minute from several series, or the reason they are not there.
export function seriesAt<K extends string>(
  series: Readonly<Record<K, readonly number[] | null | undefined>>,
  minute: number,
): Block<Record<K, number>> {
  const missing = missingSeries(series);
  if (missing !== null) return notApplicable(missing);
  const values = {} as Record<K, number>;
  for (const name of Object.keys(series) as K[]) {
    const value = atMinute(series[name], minute);
    if (value === null) return notApplicable(shortMatchReason(minute));
    values[name] = value;
  }
  return applies(values);
}
