import type { Schedule } from './features/match/schedule.tsx';

// For tests only: a Schedule on which time passes only when the test says so, so how often the
// page asks again never depends on how fast the machine is.
export interface FakeClock {
  schedule: Schedule;
  // Callbacks waiting for their time.
  pending: () => number;
  // Lets the time of every waiting callback pass: runs them in the order they were scheduled and
  // returns how many ran. Call it inside act().
  runPending: () => number;
}

export function fakeClock(): FakeClock {
  const waiting = new Map<number, () => void>();
  let next = 0;
  return {
    schedule: (run) => {
      const id = next;
      next += 1;
      waiting.set(id, run);
      return () => {
        waiting.delete(id);
      };
    },
    pending: () => waiting.size,
    runPending: () => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const run of due) run();
      return due.length;
    },
  };
}
