import { z } from 'zod';

export const processMatchMessageSchema = z.object({
  type: z.literal('process_match'),
  matchId: z.number().int().positive(),
});

export type ProcessMatchMessage = z.output<typeof processMatchMessageSchema>;

export function processMatchMessage(matchId: number): ProcessMatchMessage {
  return processMatchMessageSchema.parse({ type: 'process_match', matchId });
}

export const computeMetricsMessageSchema = z.object({
  type: z.literal('compute_metrics'),
  matchId: z.number().int().positive(),
});

export type ComputeMetricsMessage = z.output<typeof computeMetricsMessageSchema>;

export function computeMetricsMessage(matchId: number): ComputeMetricsMessage {
  return computeMetricsMessageSchema.parse({ type: 'compute_metrics', matchId });
}

// Every message processMatch sends.
export type MatchQueueMessage = ProcessMatchMessage | ComputeMetricsMessage;
