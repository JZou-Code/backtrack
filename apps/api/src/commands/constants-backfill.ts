import { buildLocalWork } from '../app/index.ts';
import {
  backfillConstants,
  DotaconstantsHistory,
  type GitHubCall,
} from '../constants-history/index.ts';
import { runCommand } from './cli.ts';

const USAGE =
  'usage: npm run constants:backfill -w apps/api [-- --limit N] [--patch 7.41d ...] [--refresh-history]';

function parseArgs(argv: readonly string[]) {
  const include: string[] = [];
  let limit = 0;
  let refreshHistory = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === '--refresh-history') refreshHistory = true;
    else if (arg === '--limit' && value !== undefined && /^\d+$/.test(value)) {
      limit = Number(value);
      i += 1;
    } else if (arg === '--patch' && value !== undefined && /^\d{1,2}\.\d{1,3}[a-z]?$/.test(value)) {
      include.push(value);
      i += 1;
    } else throw new Error(USAGE);
  }
  return { include, limit, refreshHistory };
}

function describe(call: GitHubCall): string {
  return call.kind === 'api'
    ? `GitHub API: commits of ${call.path}, page ${call.page}`
    : `GitHub raw: ${call.file}.json at ${call.sha.slice(0, 10)}`;
}

// Reads past constants from the odota/dotaconstants repository. Answers are stored as blobs, so a
// second run makes no requests for what the first one read.
runCommand(async (argv, { config, db, now, log }) => {
  const options = parseArgs(argv);
  const work = buildLocalWork({ config, db, fetch: globalThis.fetch, now });
  const calls = { api: 0, raw: 0 };
  const history = new DotaconstantsHistory({
    fetch: globalThis.fetch,
    blobs: work.deps.blobs,
    onCall: (call) => {
      calls[call.kind] += 1;
      log(describe(call));
    },
  });
  const outcome = await backfillConstants(
    { history, patches: work.deps.patches, constants: work.deps.constants, now },
    options,
  );
  console.log(`\npatches with a commit of their own: ${outcome.available.length}`);
  for (const commit of outcome.filled) {
    console.log(
      `filled ${commit.patchNumber} from ${commit.sha.slice(0, 10)} (${commit.committedAt.toISOString()}, ${commit.message})`,
    );
  }
  if (outcome.noCommit.length > 0) {
    console.log(`no commit of their own: ${outcome.noCommit.join(', ')}`);
  }
  console.log(`GitHub requests: ${calls.api} API, ${calls.raw} raw files`);
  return 0;
});
