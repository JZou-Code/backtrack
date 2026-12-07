import { z } from 'zod';
import { buildLocalWork } from '../app/index.ts';
import { runCommand } from './cli.ts';
import { describeCall, exitCodeFor, formatSummary, runMatch } from './run-match.ts';

const matchIdSchema = z
  .string({ error: 'usage: npm run match -w apps/api -- <matchId>' })
  .regex(/^\d+$/, 'the match id must be a whole number')
  .transform(Number)
  .refine((id) => Number.isSafeInteger(id) && id > 0, 'the match id must be a whole number');

runCommand(async (argv, { config, db, now, sleep, log }) => {
  const matchId = matchIdSchema.parse(argv[0]);
  const work = buildLocalWork({
    config,
    db,
    fetch: globalThis.fetch,
    now,
    onOpenDotaCall: (call) => log(describeCall(call)),
  });
  const summary = await runMatch({
    matchId,
    deps: work.deps,
    queue: work.queue,
    callLog: work.openDota,
    sleep,
    log,
  });
  console.log(`\n${formatSummary(summary)}`);
  return exitCodeFor(summary);
});
