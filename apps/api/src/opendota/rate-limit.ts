export interface RateLimit {
  remainingMinute: number | null;
  remainingDay: number | null;
}

function count(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value.trim())) return null;
  return Number(value.trim());
}

export function readRateLimit(headers: Headers | null): RateLimit {
  return {
    remainingMinute: count(headers?.get('x-rate-limit-remaining-minute') ?? null),
    remainingDay: count(headers?.get('x-rate-limit-remaining-day') ?? null),
  };
}
