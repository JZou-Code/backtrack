import type { ParsePolicy, PatchSyncPolicy, RetryPolicy } from '../config/index.ts';
import type { NewJobLimiter } from '../cost-controls/index.ts';
import {
  computeAndStoreMetrics,
  type MatchMetricsRepository,
  type MetricsOutcome,
} from '../match-metrics/index.ts';
import {
  processMatch,
  type ComputeMetricsMessage,
  type MatchJobRepository,
  type MatchRepository,
  type ParseGate,
  type ProcessMatchMessage,
  type ProcessMatchOutcome,
} from '../matches/index.ts';
import type { OpenDotaApi } from '../opendota/index.ts';
import {
  captureConstants,
  fetchPatchNotes,
  syncPatches,
  type CaptureConstantsMessage,
  type CaptureConstantsOutcome,
  type FetchPatchNotesMessage,
  type FetchPatchNotesOutcome,
  type SyncPatchesMessage,
  type SyncPatchesOutcome,
} from '../patch-sync/index.ts';
import type { ConstantsSnapshotRepository, PatchRepository } from '../patches/index.ts';
import type { Clock, Queue } from '../queue/index.ts';
import type { BlobStore } from '../storage/index.ts';
import type { ValveApi } from '../valve/index.ts';
import type { Handlers } from '../worker/index.ts';
import type { WorkMessage } from './messages.ts';

export interface WorkDeps {
  openDota: OpenDotaApi;
  valve: ValveApi;
  matches: MatchRepository;
  jobs: MatchJobRepository;
  patches: PatchRepository;
  constants: ConstantsSnapshotRepository;
  metrics: MatchMetricsRepository;
  blobs: BlobStore;
  queue: Pick<Queue<WorkMessage>, 'send'>;
  now: Clock;
  parsePolicy: ParsePolicy;
  patchSync: PatchSyncPolicy;
  parseGate: ParseGate;
  newJobs: NewJobLimiter;
  retryPolicy: RetryPolicy;
}

export type WorkResult =
  | { type: 'process_match'; message: ProcessMatchMessage; outcome: ProcessMatchOutcome }
  | { type: 'compute_metrics'; message: ComputeMetricsMessage; outcome: MetricsOutcome }
  | { type: 'sync_patches'; message: SyncPatchesMessage; outcome: SyncPatchesOutcome }
  | { type: 'fetch_patch_notes'; message: FetchPatchNotesMessage; outcome: FetchPatchNotesOutcome }
  | {
      type: 'capture_constants';
      message: CaptureConstantsMessage;
      outcome: CaptureConstantsOutcome;
    };

// One handler per message type. onResult sees what each handler did.
export function workHandlers(
  deps: WorkDeps,
  onResult: (result: WorkResult) => void = () => undefined,
): Handlers<WorkMessage> {
  return {
    process_match: async (message) => {
      const outcome = await processMatch(message, { ...deps, policy: deps.parsePolicy });
      onResult({ type: 'process_match', message, outcome });
      return outcome;
    },
    compute_metrics: async (message) => {
      const outcome = await computeAndStoreMetrics(message.matchId, deps);
      onResult({ type: 'compute_metrics', message, outcome });
      return outcome;
    },
    sync_patches: async (message) => {
      const outcome = await syncPatches(message, {
        ...deps,
        notesSpacingSeconds: deps.patchSync.notesSpacingSeconds,
      });
      onResult({ type: 'sync_patches', message, outcome });
      return outcome;
    },
    fetch_patch_notes: async (message) => {
      const outcome = await fetchPatchNotes(message, deps);
      onResult({ type: 'fetch_patch_notes', message, outcome });
      return outcome;
    },
    capture_constants: async (message) => {
      const outcome = await captureConstants(message, deps);
      onResult({ type: 'capture_constants', message, outcome });
      return outcome;
    },
  };
}
