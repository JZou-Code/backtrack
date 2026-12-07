export interface LinearScale {
  readonly domain: readonly [number, number];
  readonly range: readonly [number, number];
  map(value: number): number;
  invert(position: number): number;
}

export function linearScale(
  domain: readonly [number, number],
  range: readonly [number, number],
): LinearScale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  return {
    domain,
    range,
    map: (value) => (span === 0 ? r0 : r0 + ((value - d0) / span) * (r1 - r0)),
    invert: (position) => (r1 === r0 ? d0 : d0 + ((position - r0) / (r1 - r0)) * span),
  };
}

export const TEN_MINUTES = 600;

// Game times in seconds at every 10 minutes from 0 up to the end.
export function timeTicks(endSeconds: number, step = TEN_MINUTES): number[] {
  const ticks: number[] = [];
  for (let t = 0; t <= endSeconds; t += step) ticks.push(t);
  return ticks;
}

// The smallest of 1, 2, 2.5 and 5 times a power of ten that is at least value.
export function niceCeil(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * power >= value) return step * power;
  }
  return 10 * power;
}

// Ticks around zero, the same both ways, in clean steps: at most three on each side.
export function symmetricTicks(values: readonly number[], floor = 1): number[] {
  const largest = Math.max(floor, ...values.map((value) => Math.abs(value)));
  const step = niceCeil(largest / 3);
  const steps = Math.ceil(largest / step);
  return Array.from({ length: 2 * steps + 1 }, (_, i) => (i - steps) * step + 0);
}

// Ticks from zero up past the largest value, in clean steps: at most four above zero.
export function upwardTicks(values: readonly number[], floor = 1): number[] {
  const largest = Math.max(floor, ...values);
  const step = niceCeil(largest / 4);
  const steps = Math.ceil(largest / step);
  return Array.from({ length: steps + 1 }, (_, i) => i * step);
}

// 1,500 as 1.5K and 12,000 as 12K. Below 1,000 the number as it is.
export function compact(value: number): string {
  const magnitude = Math.abs(value);
  if (magnitude < 1000) return String(Math.round(magnitude));
  const thousands = magnitude / 1000;
  return `${Number.isInteger(thousands) ? thousands : thousands.toFixed(1).replace(/\.0$/, '')}K`;
}
