import type { Knex } from 'knex';
import type { Config } from '../config/index.ts';
import type { Fetch } from '../http-client/index.ts';
import {
  createModelRunLimiter,
  createNewJobLimiter,
  createParseGate,
  InMemoryCounterStore,
  type CounterStore,
} from '../cost-controls/index.ts';
import { loadToolData, RunBoard, type ModelServiceDeps } from '../review/index.ts';
import { AnthropicModelClient } from '../review/harness/index.ts';
import { KnexModelAnswerRepository, KnexModelRunRepository } from '../review/runs/index.ts';
import { KnexMatchMetricsRepository } from '../match-metrics/index.ts';
import { KnexMatchJobRepository, KnexMatchRepository } from '../matches/index.ts';
import { OpenDotaClient, TrackedOpenDotaClient, type OpenDotaCall } from '../opendota/index.ts';
import { KnexConstantsSnapshotRepository, KnexPatchRepository } from '../patches/index.ts';
import { InMemoryQueue, type Clock } from '../queue/index.ts';
import { LocalBlobStore } from '../storage/index.ts';
import { TrackedValveClient, ValveClient, type ValveCall } from '../valve/index.ts';
import type { WorkDeps } from './handlers.ts';
import type { WorkMessage } from './messages.ts';

export interface LocalWorkOptions {
  config: Config;
  db: Knex;
  fetch: Fetch;
  now: Clock;
  onOpenDotaCall?: (call: OpenDotaCall) => void;
  onValveCall?: (call: ValveCall) => void;
  // Lines about the review model, such as a refused request.
  log?: (line: string) => void;
}

export interface LocalWork {
  deps: WorkDeps;
  queue: InMemoryQueue<WorkMessage>;
  openDota: TrackedOpenDotaClient;
  valve: TrackedValveClient;
  // The model behind the review, null when no key is configured: the sample generator serves.
  review: ModelServiceDeps | null;
}

// The output limit of one model turn. Runs are capped as a whole by the config.
const MAX_OUTPUT_TOKENS = 16_000;

function buildReviewModel(
  config: Config,
  db: Knex,
  deps: WorkDeps,
  counters: CounterStore,
  now: Clock,
  log: (line: string) => void,
): ModelServiceDeps | null {
  const { model } = config;
  if (model.apiKey === null) return null;
  return {
    setup: {
      client: new AnthropicModelClient({
        log,
        apiKey: model.apiKey,
        model: model.model,
        effort: model.effort,
      }),
      caps: {
        maxSteps: model.maxSteps,
        maxTokens: model.maxRunTokens,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
      },
    },
    loadData: (matchId, state) => loadToolData(matchId, state.metrics, state.changes, deps),
    runs: new KnexModelRunRepository(db),
    answers: new KnexModelAnswerRepository(db),
    limiter: createModelRunLimiter(counters, model),
    board: new RunBoard(),
    now,
  };
}

// Real clients, Postgres, a blob folder and an in-memory queue, for the local commands.
export function buildLocalWork(options: LocalWorkOptions): LocalWork {
  const { config, db, fetch, now } = options;
  const openDota = new TrackedOpenDotaClient(new OpenDotaClient({ ...config.openDota, fetch }), {
    now,
    onCall: options.onOpenDotaCall,
  });
  const valve = new TrackedValveClient(
    new ValveClient({ baseUrl: config.valve.datafeedBaseUrl, fetch }),
    { now, onCall: options.onValveCall },
  );
  const queue = new InMemoryQueue<WorkMessage>({ now, visibilityTimeoutSeconds: 30 });
  // Counts live as long as the process. docs/decisions.md says why that is enough locally.
  const counters = new InMemoryCounterStore();
  const deps: WorkDeps = {
    openDota,
    valve,
    matches: new KnexMatchRepository(db),
    jobs: new KnexMatchJobRepository(db),
    patches: new KnexPatchRepository(db),
    constants: new KnexConstantsSnapshotRepository(db),
    metrics: new KnexMatchMetricsRepository(db),
    blobs: new LocalBlobStore({ dir: config.blobDir }),
    queue,
    now,
    parsePolicy: config.parsePolicy,
    patchSync: config.patchSync,
    parseGate: createParseGate(counters, config.costLimits),
    newJobs: createNewJobLimiter(counters, config.costLimits),
    retryPolicy: config.retryPolicy,
  };
  return {
    openDota,
    valve,
    queue,
    deps,
    review: buildReviewModel(config, db, deps, counters, now, options.log ?? (() => undefined)),
  };
}
