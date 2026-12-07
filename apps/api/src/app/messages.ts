import { z } from 'zod';
import {
  computeMetricsMessageSchema,
  processMatchMessageSchema,
  type MatchQueueMessage,
} from '../matches/index.ts';
import {
  captureConstantsMessageSchema,
  fetchPatchNotesMessageSchema,
  syncPatchesMessageSchema,
  type PatchSyncMessage,
} from '../patch-sync/index.ts';

// Every message the queue carries. A queue that hands over text, such as SQS, parses with this.
export const workMessageSchema = z.discriminatedUnion('type', [
  processMatchMessageSchema,
  computeMetricsMessageSchema,
  syncPatchesMessageSchema,
  fetchPatchNotesMessageSchema,
  captureConstantsMessageSchema,
]);

export type WorkMessage = MatchQueueMessage | PatchSyncMessage;
