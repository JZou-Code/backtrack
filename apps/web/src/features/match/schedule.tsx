import { createContext, useContext, type ReactElement, type ReactNode } from 'react';

// Runs a callback after a delay and returns a function that cancels it. The page asks again for a
// job or a review through this, so a test can pass its own and decide when the time has passed.
export type Schedule = (run: () => void, delayMs: number) => () => void;

const timerSchedule: Schedule = (run, delayMs) => {
  const timer = setTimeout(run, delayMs);
  return () => clearTimeout(timer);
};

const ScheduleContext = createContext<Schedule>(timerSchedule);

export interface ScheduleProviderProps {
  schedule: Schedule;
  children: ReactNode;
}

export function ScheduleProvider({ schedule, children }: ScheduleProviderProps): ReactElement {
  return <ScheduleContext value={schedule}>{children}</ScheduleContext>;
}

export function useSchedule(): Schedule {
  return useContext(ScheduleContext);
}
