// The one seam between the harness and a model. A scripted fake drives the tests; the Anthropic
// client drives real runs. Neither the loop nor the tools know which one they talk to.

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

export interface ToolResultMessage {
  callId: string;
  content: string;
  isError: boolean;
}

// The conversation after the first message, in a form no provider owns. raw carries what the
// provider needs to send an assistant turn back unchanged, such as thinking blocks.
export type HarnessMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; calls: ToolCall[]; text: string; raw?: unknown }
  | { role: 'tool_results'; results: ToolResultMessage[] };

export interface ToolSpecForModel {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ModelRequest {
  // Stable across runs of the same prompt version, so it can be cached.
  system: string;
  messages: HarnessMessage[];
  tools: ToolSpecForModel[];
  // The JSON schema the final answer must follow.
  outputSchema: Record<string, unknown>;
  // none: answer now, with no more tool calls.
  toolChoice: 'auto' | 'none';
  maxOutputTokens: number;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export const NO_USAGE: Usage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
}

export function totalTokens(usage: Usage): number {
  return usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
}

export type ModelTurn =
  | { kind: 'tool_calls'; calls: ToolCall[]; text: string; usage: Usage; raw?: unknown }
  // The final answer as the model wrote it: JSON text, checked by the harness.
  | { kind: 'final'; text: string; usage: Usage; raw?: unknown }
  // The model stopped without an answer: a refusal, or the output limit.
  | { kind: 'stopped'; reason: string; usage: Usage };

export interface ModelClient {
  readonly model: string;
  turn(request: ModelRequest): Promise<ModelTurn>;
}

// A failure talking to the model, with nothing of the request in its message.
export class ModelError extends Error {
  override name = 'ModelError';
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.status = status;
  }
}

// Published prices in US dollars per million tokens (Anthropic's model table, cached in the
// claude-api skill on 2026-11-03). Cache writes are 1.25 times input for the 5-minute cache; the
// Haiku cache read is a tenth of its input price, by the same rule as the others.
export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export const PRICES: Readonly<Record<string, Price>> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

// The cost of a run in US dollars; null for a model with no price here.
export function costUsd(model: string, usage: Usage): number | null {
  const price = PRICES[model];
  if (price === undefined) return null;
  const cost =
    (usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite) /
    1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
