import { buildLocalWork } from '../app/index.ts';
import { runCommand } from './cli.ts';
import { describeCall } from './run-match.ts';
import { formatPatchSyncSummary, patchSyncExitCode, runPatchSync } from './run-patch-sync.ts';

const USAGE = 'usage: npm run patches:sync -w apps/api [-- --reload-notes]';

runCommand(async (argv, { config, db, now, sleep, log }) => {
  if (argv.some((arg) => arg !== '--reload-notes')) throw new Error(USAGE);
  const work = buildLocalWork({
    config,
    db,
    fetch: globalThis.fetch,
    now,
    onOpenDotaCall: (call) => log(describeCall(call)),
  });
  const summary = await runPatchSync({
    deps: work.deps,
    queue: work.queue,
    openDotaLog: work.openDota,
    valveLog: work.valve,
    reloadNotes: argv.includes('--reload-notes'),
    sleep,
    log,
  });
  console.log(`\n${formatPatchSyncSummary(summary)}`);
  return patchSyncExitCode(summary);
});
