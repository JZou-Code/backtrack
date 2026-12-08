import Anthropic from '@anthropic-ai/sdk';
import {
  ModelError,
  type HarnessMessage,
  type ModelClient,
  type ModelRequest,
  type ModelTurn,
  type Usage,
} from './model.ts';

export type Effort = 'low' | 'medium' | 'high';

export interface AnthropicModelOptions {
  // Only ever the key from this repository's .env, passed in. The client never reads the
  // environment for credentials or the base URL.
  apiKey: string;
  model: string;
  effort: Effort;
  timeoutMs?: number;
  // For tests: a fetch that never reaches the network.
  fetch?: typeof globalThis.fetch;
  // Where a refused request is logged, as one line made by apiErrorLine.
  log?: (line: string) => void;
}

// The API's error as one log line: status, error type, request id and the API's message, with
// anything in quotes and any long unbroken token removed and the key cut out, so the line can
// hold neither the key nor text from the request (the API quotes request content when it cites
// it). At most 300 characters.
export function apiErrorLine(
  error: { status?: unknown; error?: unknown; requestID?: unknown },
  apiKey: string,
): string {
  const status = typeof error.status === 'number' ? error.status : 'no status';
  const body: unknown = error.error;
  const inner =
    typeof body === 'object' &&
    body !== null &&
    'error' in body &&
    typeof body.error === 'object' &&
    body.error !== null
      ? (body.error as { type?: unknown; message?: unknown })
      : {};
  const type = typeof inner.type === 'string' ? inner.type : 'unknown';
  const raw = typeof inner.message === 'string' ? inner.message : '';
  const message = raw
    .split(apiKey)
    .join('[key]')
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '[quoted]')
    .replace(/\S{40,}/g, '[long]')
    .replace(/\s+/g, ' ')
    .slice(0, 300);
  const requestId = typeof error.requestID === 'string' ? error.requestID : 'none';
  return `review: the model API refused a request: status ${status}, ${type}, request ${requestId}: ${message}`;
}

const BASE_URL = 'https://api.anthropic.com';

function toParam(message: HarnessMessage): Anthropic.MessageParam {
  switch (message.role) {
    case 'user':
      return { role: 'user', content: message.text };
    case 'assistant':
      // The response content goes back unchanged, thinking blocks included.
      return {
        role: 'assistant',
        content: (message.raw as Anthropic.ContentBlockParam[] | undefined) ?? message.text,
      };
    case 'tool_results':
      return {
        role: 'user',
        content: message.results.map((result): Anthropic.ToolResultBlockParam => ({
          type: 'tool_result',
          tool_use_id: result.callId,
          content: result.content,
          is_error: result.isError,
        })),
      };
  }
}

function usageOf(response: Anthropic.Message): Usage {
  return {
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
  };
}

// The Messages API through the official SDK: a manual tool loop driven by the harness, the final
// answer as structured output (output_config.format), and automatic prompt caching so each turn
// reads the system prompt, tools and match context from the cache.
export class AnthropicModelClient implements ModelClient {
  readonly model: string;
  readonly #client: Anthropic;
  readonly #effort: Effort;
  readonly #apiKey: string;
  readonly #log: (line: string) => void;

  constructor(options: AnthropicModelOptions) {
    this.#apiKey = options.apiKey;
    this.#log = options.log ?? (() => undefined);
    this.model = options.model;
    this.#effort = options.effort;
    this.#client = new Anthropic({
      apiKey: options.apiKey,
      authToken: null,
      baseURL: BASE_URL,
      timeout: options.timeoutMs ?? 120_000,
      maxRetries: 2,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });
  }

  async turn(request: ModelRequest): Promise<ModelTurn> {
    let response: Anthropic.Message;
    try {
      response = await this.#client.messages.create({
        model: this.model,
        max_tokens: request.maxOutputTokens,
        cache_control: { type: 'ephemeral' },
        system: request.system,
        messages: request.messages.map(toParam),
        tools: request.tools.map((tool): Anthropic.Tool => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.inputSchema as Anthropic.Tool.InputSchema,
        })),
        tool_choice: { type: request.toolChoice },
        output_config: {
          effort: this.#effort,
          format: { type: 'json_schema', schema: request.outputSchema },
        },
      });
    } catch (error) {
      if (error instanceof Anthropic.APIError) {
        const status = typeof error.status === 'number' ? error.status : null;
        this.#log(apiErrorLine(error, this.#apiKey));
        throw new ModelError(`the model API answered ${status ?? 'without a status'}`, status);
      }
      throw new ModelError(error instanceof Error ? error.name : 'the model call failed');
    }
    const usage = usageOf(response);
    if (response.stop_reason === 'refusal') {
      return { kind: 'stopped', reason: 'the model declined to answer', usage };
    }
    if (response.stop_reason === 'max_tokens') {
      return { kind: 'stopped', reason: 'the answer ran past the output limit', usage };
    }
    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('');
    const calls = response.content
      .filter((block): block is Anthropic.ToolUseBlock => block.type === 'tool_use')
      .map((block) => ({ id: block.id, name: block.name, input: block.input }));
    if (calls.length > 0) return { kind: 'tool_calls', calls, text, usage, raw: response.content };
    return { kind: 'final', text, usage, raw: response.content };
  }
}
