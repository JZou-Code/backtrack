import type { ReviewResponse } from '@backtrack/shared';

// How long a settled result nobody collected is kept.
export const SETTLED_TTL_MS = 10 * 60 * 1000;

interface Entry {
  startedAt: Date;
  done: Promise<void>;
  settled: ReviewResponse | null;
  settledAt: number | null;
}

export type BoardState =
  { kind: 'running'; startedAt: Date } | { kind: 'settled'; response: ReviewResponse };

// The review runs of this process, so a review is a started run the page polls: one run per cache
// key however many requests ask for it while it runs. A settled result is handed to the next
// request once, then forgotten: an answered review is in the answer cache by then, and asking
// again after a failure starts a new run.
export class RunBoard {
  readonly #entries = new Map<string, Entry>();
  readonly #clock: () => number;

  constructor(clock: () => number = Date.now) {
    this.#clock = clock;
  }

  // The run under a key: running with its start, or its settled result, handed out once.
  poll(key: string): BoardState | null {
    this.#sweep();
    const entry = this.#entries.get(key);
    if (entry === undefined) return null;
    if (entry.settled === null) return { kind: 'running', startedAt: entry.startedAt };
    this.#entries.delete(key);
    return { kind: 'settled', response: entry.settled };
  }

  // Starts a run under a key and holds its result until a request collects it.
  start(key: string, startedAt: Date, run: () => Promise<ReviewResponse>): void {
    const entry: Entry = { startedAt, done: Promise.resolve(), settled: null, settledAt: null };
    entry.done = run()
      .catch((): ReviewResponse => ({
        status: 'failed',
        reason: 'the review run stopped on an error',
      }))
      .then((response) => {
        entry.settled = response;
        entry.settledAt = this.#clock();
      });
    this.#entries.set(key, entry);
  }

  get running(): number {
    return [...this.#entries.values()].filter((entry) => entry.settled === null).length;
  }

  // Resolves when every run started so far has settled. For tests and shutdown.
  async idle(): Promise<void> {
    await Promise.all([...this.#entries.values()].map((entry) => entry.done));
  }

  #sweep(): void {
    const now = this.#clock();
    for (const [key, entry] of this.#entries) {
      if (entry.settledAt !== null && now - entry.settledAt > SETTLED_TTL_MS) {
        this.#entries.delete(key);
      }
    }
  }
}
