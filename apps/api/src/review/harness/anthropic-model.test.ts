import { describe, expect, it, vi } from 'vitest';
import { AnthropicModelClient } from './anthropic-model.ts';
import type { ModelRequest } from './model.ts';

const REQUEST: ModelRequest = {
  system: 'system text',
  messages: [
    { role: 'user', text: 'context' },
    {
      role: 'assistant',
      calls: [{ id: 't1', name: 'deaths', input: { player: 2 } }],
      text: '',
      raw: [{ type: 'tool_use', id: 't1', name: 'deaths', input: { player: 2 } }],
    },
    { role: 'tool_results', results: [{ callId: 't1', content: '{"result":{}}', isError: false }] },
  ],
  tools: [
    {
      name: 'deaths',
      description: 'Deaths of a player.',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
  outputSchema: {
    type: 'object',
    properties: { answer: { type: 'string' } },
    required: ['answer'],
    additionalProperties: false,
  },
  toolChoice: 'auto',
  maxOutputTokens: 4000,
};

function answering(body: unknown, status = 200) {
  return vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
}

const MESSAGE = {
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  stop_reason: 'end_turn',
  stop_sequence: null,
  content: [{ type: 'text', text: '{"answer":"x"}' }],
  usage: {
    input_tokens: 120,
    output_tokens: 30,
    cache_read_input_tokens: 4000,
    cache_creation_input_tokens: 50,
  },
};

describe('AnthropicModelClient, against a fake fetch', () => {
  it('sends the key it was given, the tools, the output format and caching, and reads the answer', async () => {
    const fetch = answering(MESSAGE);
    const client = new AnthropicModelClient({
      apiKey: 'test-key',
      model: 'claude-opus-5-5',
      effort: 'medium',
      fetch,
    });

    const turn = await client.turn(REQUEST);

    expect(turn).toEqual({
      kind: 'final',
      text: '{"answer":"x"}',
      usage: { inputTokens: 120, outputTokens: 30, cacheReadTokens: 4000, cacheWriteTokens: 50 },
      raw: MESSAGE.content,
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url instanceof URL ? url.href : typeof url === 'string' ? url : url?.url).toBe(
      'https://api.anthropic.com/v1/messages',
    );
    const headers = new Headers(init?.headers);
    // This SDK version sends the key it was given as a bearer token, and nothing else.
    expect(headers.get('authorization')).toBe('Bearer test-key');
    expect(headers.get('x-api-key')).toBeNull();
    const body = JSON.parse(init?.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 4000,
      cache_control: { type: 'ephemeral' },
      system: 'system text',
      tool_choice: { type: 'auto' },
      output_config: {
        effort: 'medium',
        format: { type: 'json_schema', schema: REQUEST.outputSchema },
      },
      tools: [
        {
          name: 'deaths',
          description: 'Deaths of a player.',
          input_schema: { type: 'object', properties: {} },
        },
      ],
    });
    expect(body.messages).toEqual([
      { role: 'user', content: 'context' },
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 't1', name: 'deaths', input: { player: 2 } }],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 't1', content: '{"result":{}}', is_error: false },
        ],
      },
    ]);
  });

  it('turns tool use, a refusal and the output limit into turns', async () => {
    const make = (patch: Record<string, unknown>) =>
      new AnthropicModelClient({
        apiKey: 'k',
        model: 'claude-opus-5-5',
        effort: 'low',
        fetch: answering({ ...MESSAGE, ...patch }),
      });

    await expect(
      make({
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 'a', name: 'objectives', input: {} }],
      }).turn(REQUEST),
    ).resolves.toMatchObject({
      kind: 'tool_calls',
      calls: [{ id: 'a', name: 'objectives', input: {} }],
    });
    await expect(make({ stop_reason: 'refusal' }).turn(REQUEST)).resolves.toMatchObject({
      kind: 'stopped',
      reason: 'the model declined to answer',
    });
    await expect(make({ stop_reason: 'max_tokens' }).turn(REQUEST)).resolves.toMatchObject({
      kind: 'stopped',
    });
  });

  it('reports an API error by its status only', async () => {
    const client = new AnthropicModelClient({
      apiKey: 'k',
      model: 'claude-opus-5-5',
      effort: 'low',
      fetch: answering(
        { type: 'error', error: { type: 'invalid_request_error', message: 'bad' } },
        400,
      ),
    });

    await expect(client.turn(REQUEST)).rejects.toMatchObject({
      name: 'ModelError',
      status: 400,
      message: 'the model API answered 400',
    });
  });

  it('logs a refused request as one line with the API reason, never the key or quoted request text', async () => {
    const key = 'sk-test-0123456789abcdefghijklmnopqrstuvwxyz0123456789';
    const lines: string[] = [];
    const client = new AnthropicModelClient({
      apiKey: key,
      model: 'claude-opus-5-5',
      effort: 'low',
      log: (line) => lines.push(line),
      fetch: answering(
        {
          type: 'error',
          error: {
            type: 'invalid_request_error',
            message: `The compiled grammar is too large. messages.0.content: "was my positioning bad?" key ${key} 'more user text'`,
          },
        },
        400,
      ),
    });

    await expect(client.turn(REQUEST)).rejects.toMatchObject({ status: 400 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^review: the model API refused a request: status 400, invalid_request_error, request \S+: The compiled grammar is too large\./,
    );
    expect(lines[0]).not.toContain(key);
    expect(lines[0]).not.toContain('positioning');
    expect(lines[0]).not.toContain('more user text');
    expect(lines[0]?.length).toBeLessThanOrEqual(400);
  });
});
