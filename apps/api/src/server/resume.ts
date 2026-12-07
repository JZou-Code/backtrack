import {
  processMatchMessage,
  secondsUntilDue,
  type MatchJobRepository,
  type MatchQueueMessage,
} from '../matches/index.ts';
import type { Clock, Queue } from '../queue/index.ts';

export interface ResumeDeps {
  jobs: Pick<MatchJobRepository, 'listOpen'>;
  queue: Pick<Queue<MatchQueueMessage>, 'send'>;
  now: Clock;
}

// An in-memory queue forgets its messages when the process stops. On start, every job that is
// not final gets its message back, held until its next check is due.
export async function resumeOpenJobs(deps: ResumeDeps): Promise<number[]> {
  const now = deps.now();
  const open = await deps.jobs.listOpen();
  for (const job of open) {
    await deps.queue.send(processMatchMessage(job.matchId), {
      delaySeconds: secondsUntilDue(job.nextCheckAt, now),
    });
  }
  return open.map((job) => job.matchId);
}
