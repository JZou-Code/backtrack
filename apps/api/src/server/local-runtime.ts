import type { Health } from '@backtrack/shared';
import type { Express } from 'express';
import { workHandlers, type WorkDeps, type WorkMessage, type WorkResult } from '../app/index.ts';
import { createApp } from '../http/index.ts';
import {
  getMatchPatchChanges,
  getMatchState,
  retryMatch,
  submitMatch,
} from '../match-api/index.ts';
import { loadGameConstants } from '../match-metrics/index.ts';
import {
  answerQuestion,
  getReview,
  sampleGenerator,
  type ModelServiceDeps,
  type ReviewServiceDeps,
} from '../review/index.ts';
import { listPatches, readPatchPage } from '../patch-changes/index.ts';
import type { InMemoryQueue } from '../queue/index.ts';
import { runWorker, type Sleep } from '../worker/index.ts';
import { resumeOpenJobs } from './resume.ts';

export interface LocalRuntimeOptions {
  deps: WorkDeps;
  queue: InMemoryQueue<WorkMessage>;
  // Sleeps for ms, or less when the signal aborts.
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  log: (line: string) => void;
  idleMs?: number;
  // The model behind the review; without it the sample generator serves.
  review?: ModelServiceDeps | null;
}

export interface LocalRuntime {
  app: Express;
  // Queues the open jobs again and starts the worker loop.
  start(): Promise<void>;
  // Stops the worker loop and waits for the message in hand to finish.
  stop(): Promise<void>;
}

export function describeResult(result: WorkResult): string {
  switch (result.type) {
    case 'process_match': {
      const { outcome } = result;
      const status = outcome.action === 'skipped' ? `skipped, ${outcome.reason}` : outcome.status;
      return `process_match ${result.message.matchId}: ${outcome.action}, ${status}`;
    }
    case 'compute_metrics':
      return `compute_metrics ${result.message.matchId}: ${result.outcome.action}`;
    case 'sync_patches':
      return `sync_patches: ${result.outcome.newPatches.length} new patches`;
    case 'fetch_patch_notes':
      return `fetch_patch_notes ${result.message.patchNumber}: ${result.outcome.action}`;
    case 'capture_constants':
      return `capture_constants ${result.message.patchNumber}: ${result.outcome.action}`;
  }
}

// Local only: the API process owns the in-memory queue and runs the worker beside the HTTP
// server. On AWS the queue is SQS and each message is its own Lambda invocation.
export function createLocalRuntime(options: LocalRuntimeOptions): LocalRuntime {
  const { deps, queue, log } = options;
  const controller = new AbortController();
  let loop: Promise<void> | null = null;

  const health = (): Health => ({
    ok: loop !== null && !controller.signal.aborted,
    queuedMessages: queue.size,
    workerRunning: loop !== null && !controller.signal.aborted,
  });

  const reviewDeps: ReviewServiceDeps = {
    state: (matchId) => getMatchState(matchId, deps),
    patchNotes: (matchId) => getMatchPatchChanges(matchId, deps),
    generator: sampleGenerator,
    model: options.review ?? null,
  };

  const app = createApp({
    matches: {
      submit: (request, clientId) => submitMatch(request, clientId, deps),
      get: (matchId) => getMatchState(matchId, deps),
      retry: (matchId, clientId) => retryMatch(matchId, clientId, deps),
      patchNotes: (matchId) => getMatchPatchChanges(matchId, deps),
      review: (matchId, playerSlot, clientId) =>
        getReview(matchId, playerSlot, reviewDeps, clientId),
      answer: (matchId, request, clientId) =>
        answerQuestion(matchId, request, reviewDeps, clientId),
    },
    patches: {
      list: () => listPatches(deps.patches),
      get: async (patchNumber) =>
        readPatchPage(
          patchNumber,
          deps.patches,
          await loadGameConstants(deps, patchNumber, { abilityNames: true }),
        ),
    },
    health,
    log,
  });

  const sleep: Sleep = (ms) => options.sleep(ms, controller.signal);

  return {
    app,
    async start() {
      const resumed = await resumeOpenJobs(deps);
      if (resumed.length > 0) log(`resumed ${resumed.length} open jobs: ${resumed.join(', ')}`);
      loop = runWorker({
        queue,
        handlers: workHandlers(deps, (result) => log(describeResult(result))),
        now: deps.now,
        sleep,
        untilEmpty: false,
        signal: controller.signal,
        idleMs: options.idleMs ?? 1000,
        onError: (message, error, receiveCount) =>
          log(
            `${message.type} failed (${receiveCount} so far), it comes back later: ${error instanceof Error ? error.message : String(error)}`,
          ),
        onDropped: (message, reason) => log(`${message.type} dropped: ${reason}`),
      }).then(() => undefined);
    },
    async stop() {
      controller.abort();
      await loop;
    },
  };
}
