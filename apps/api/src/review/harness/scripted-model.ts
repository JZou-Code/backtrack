import type { ModelClient, ModelRequest, ModelTurn, Usage } from './model.ts';

// One scripted turn: a fixed answer, or a function of the request it receives, so a test can
// answer with what the tools returned.
export type ScriptedTurn = ModelTurn | ((request: ModelRequest) => ModelTurn) | Error;

export const SCRIPT_USAGE: Usage = {
  inputTokens: 1000,
  outputTokens: 200,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

// A model for tests and for the eval runner without a key: it plays its turns in order and
// records every request it was sent.
export class ScriptedModel implements ModelClient {
  readonly model: string;
  readonly requests: ModelRequest[] = [];
  readonly #turns: ScriptedTurn[];

  constructor(turns: ScriptedTurn[], model = 'scripted') {
    this.#turns = [...turns];
    this.model = model;
  }

  turn(request: ModelRequest): Promise<ModelTurn> {
    this.requests.push(structuredClone(request));
    const next = this.#turns.shift();
    if (next === undefined) return Promise.reject(new Error('the script has no more turns'));
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve(typeof next === 'function' ? next(request) : next);
  }
}

export function toolCalls(...calls: [string, unknown][]): ModelTurn {
  return {
    kind: 'tool_calls',
    calls: calls.map(([name, input], index) => ({ id: `call-${index}-${name}`, name, input })),
    text: '',
    usage: SCRIPT_USAGE,
  };
}

export function finalAnswer(value: unknown): ModelTurn {
  return { kind: 'final', text: JSON.stringify(value), usage: SCRIPT_USAGE };
}
