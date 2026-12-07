import { vi } from 'vitest';
import type { WorkDeps, WorkMessage } from '../app/index.ts';
import {
  DEFAULT_PARSE_POLICY,
  DEFAULT_PATCH_SYNC_POLICY,
  DEFAULT_RETRY_POLICY,
} from '../config/index.ts';
import { ALLOW_ALL_JOBS } from '../cost-controls/index.ts';
import { InMemoryMatchMetricsRepository } from '../match-metrics/index.ts';
import {
  ALWAYS_PARSE,
  InMemoryMatchJobRepository,
  InMemoryMatchRepository,
} from '../matches/index.ts';
import { TrackedOpenDotaClient, type OpenDotaApi } from '../opendota/index.ts';
import { InMemoryConstantsSnapshotRepository, InMemoryPatchRepository } from '../patches/index.ts';
import { InMemoryQueue } from '../queue/index.ts';
import { InMemoryBlobStore } from '../storage/index.ts';
import { TrackedValveClient, type ValveApi } from '../valve/index.ts';
import type { Sleep } from '../worker/index.ts';

export const TEST_START = Date.parse('2026-12-07T10:00:00Z');

// Every dependency of the work handlers, in memory, with fake clients and a clock that only
// moves when sleep is called.
export function inMemoryWork() {
  let time = TEST_START;
  const now = () => new Date(time);
  const sleep = vi.fn<Sleep>((ms) => {
    time += ms;
    return Promise.resolve();
  });
  const openDotaApi = {
    getMatch: vi.fn<OpenDotaApi['getMatch']>(),
    requestParse: vi.fn<OpenDotaApi['requestParse']>(),
    getParseJob: vi.fn<OpenDotaApi['getParseJob']>(),
    getConstants: vi.fn<OpenDotaApi['getConstants']>(),
  };
  const valveApi = {
    listPatches: vi.fn<ValveApi['listPatches']>(),
    getPatchNotes: vi.fn<ValveApi['getPatchNotes']>(),
    getPatchNotesRaw: vi.fn<ValveApi['getPatchNotesRaw']>(),
  };
  const openDota = new TrackedOpenDotaClient(openDotaApi, { now });
  const valve = new TrackedValveClient(valveApi, { now });
  const queue = new InMemoryQueue<WorkMessage>({ now });
  const patches = new InMemoryPatchRepository();
  const blobs = new InMemoryBlobStore();
  const matches = new InMemoryMatchRepository();
  const deps: WorkDeps = {
    openDota,
    valve,
    matches,
    jobs: new InMemoryMatchJobRepository(),
    patches,
    constants: new InMemoryConstantsSnapshotRepository(patches),
    metrics: new InMemoryMatchMetricsRepository(matches),
    blobs,
    queue,
    now,
    parsePolicy: DEFAULT_PARSE_POLICY,
    patchSync: DEFAULT_PATCH_SYNC_POLICY,
    parseGate: ALWAYS_PARSE,
    newJobs: ALLOW_ALL_JOBS,
    retryPolicy: DEFAULT_RETRY_POLICY,
  };
  return {
    deps,
    queue,
    blobs,
    openDotaApi,
    valveApi,
    openDota,
    valve,
    now,
    sleep,
    advance(seconds: number) {
      time += seconds * 1000;
    },
  };
}
