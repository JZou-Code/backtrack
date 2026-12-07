import { z } from 'zod';
import { buildLocalWork } from '../app/index.ts';
import { computeAndStoreMetrics } from '../match-metrics/index.ts';
import { formatMatchMetrics } from '../metrics/index.ts';
import { runCommand } from './cli.ts';

const matchIdSchema = z
  .string({ error: 'usage: npm run metrics -w apps/api -- <matchId>' })
  .regex(/^\d+$/, 'the match id must be a whole number')
  .transform(Number)
  .refine((id) => Number.isSafeInteger(id) && id > 0, 'the match id must be a whole number');

// Works from the stored blob only. Any network request fails at once.
const noNetwork = () => Promise.reject(new Error('npm run metrics makes no network calls'));

runCommand(async (argv, { config, db, now }) => {
  const matchId = matchIdSchema.parse(argv[0]);
  const work = buildLocalWork({ config, db, fetch: noNetwork, now });
  const outcome = await computeAndStoreMetrics(matchId, work.deps);
  if (outcome.action === 'skipped') {
    console.error(`Match ${matchId} is not stored. Run npm run match -- ${matchId} first.`);
    return 1;
  }
  if (outcome.action !== 'computed') {
    console.error(
      `Metrics for match ${matchId} could not be computed: ${outcome.action === 'failed' ? outcome.reason : outcome.action}`,
    );
    return 1;
  }
  console.log(formatMatchMetrics(outcome.metrics));
  console.log(
    `\nStored in match_metrics, version ${outcome.metrics.metricsVersion}. Calls made: none.`,
  );
  return 0;
});
