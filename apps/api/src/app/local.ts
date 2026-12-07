import type { Knex } from 'knex';
import type { Config } from '../config/index.ts';
import type { Fetch } from '../http-client/index.ts';
import {
  createNewJobLimiter,
  createParseGate,
  InMemoryCounterStore,
} from '../cost-controls/index.ts';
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
}

export interface LocalWork {
  deps: WorkDeps;
  queue: InMemoryQueue<WorkMessage>;
  openDota: TrackedOpenDotaClient;
  valve: TrackedValveClient;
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
  return {
    openDota,
    valve,
    queue,
    deps: {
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
    },
  };
}
