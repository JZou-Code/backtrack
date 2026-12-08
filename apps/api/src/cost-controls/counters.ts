// Counts in fixed windows of time. A window of 86400 seconds is a UTC day.

export interface CounterResult {
  // Whether this call was counted. It is not when the count had reached the limit.
  allowed: boolean;
  // The count in the current window after this call.
  count: number;
  // When the current window ends and the count starts again from 0.
  resetAt: Date;
}

// Where counts are kept. In memory for one process now; a table or another shared store when
// more than one process serves the page.
export interface CounterStore {
  // Adds amount (1 by default) when the count stays within the limit. A negative amount gives
  // back what an earlier call took too much of, such as an estimate above the real cost.
  take(
    key: string,
    limit: number,
    windowSeconds: number,
    now: Date,
    amount?: number,
  ): Promise<CounterResult>;
}

export function windowStart(now: Date, windowSeconds: number): Date {
  const size = windowSeconds * 1000;
  return new Date(Math.floor(now.getTime() / size) * size);
}

export class InMemoryCounterStore implements CounterStore {
  readonly #counts = new Map<string, { start: number; count: number }>();

  take(
    key: string,
    limit: number,
    windowSeconds: number,
    now: Date,
    amount = 1,
  ): Promise<CounterResult> {
    const start = windowStart(now, windowSeconds).getTime();
    const resetAt = new Date(start + windowSeconds * 1000);
    const current = this.#counts.get(key);
    const count = current?.start === start ? current.count : 0;
    if (count + amount > limit) return Promise.resolve({ allowed: false, count, resetAt });
    this.#counts.set(key, { start, count: count + amount });
    return Promise.resolve({ allowed: true, count: count + amount, resetAt });
  }
}
