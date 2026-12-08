import type { QuestionAnswer } from '@backtrack/shared';
import { z } from 'zod';
import type { ModelClient, ModelRequest, ModelTurn } from '../harness/index.ts';
import { SCRIPT_USAGE } from '../harness/index.ts';
import type { ToolCallRecord } from '../harness/index.ts';

// One entry of an eval set: a stored match, who asks, the question, and what a good answer holds.
export const evalEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  matchId: z.int().positive(),
  playerSlot: z.int().min(0).max(255).nullable(),
  question: z.string().min(1).max(200),
  expect: z.object({
    // Text the answer must contain, compared without case.
    facts: z.array(z.string().min(1)).default([]),
    evidenceKinds: z.array(z.string()).default([]),
    tools: z.array(z.string()).default([]),
  }),
});
export type EvalEntry = z.infer<typeof evalEntrySchema>;

export const evalSetSchema = z.object({
  note: z.string().optional(),
  entries: z.array(evalEntrySchema).min(1),
});

export interface EvalScore {
  id: string;
  pass: boolean;
  factsMissing: string[];
  evidenceKindsMissing: string[];
  toolsMissing: string[];
  // Set when the run gave no answer, or the citation check refused it.
  failure: string | null;
}

export function scoreAnswer(
  entry: EvalEntry,
  answer: QuestionAnswer | null,
  calls: readonly ToolCallRecord[],
  failure: string | null,
): EvalScore {
  const text = (answer?.answer ?? '').toLowerCase();
  const kinds = new Set((answer?.evidence ?? []).map((e) => e.kind));
  const tools = new Set(calls.filter((c) => c.ok).map((c) => c.name));
  const factsMissing = entry.expect.facts.filter((fact) => !text.includes(fact.toLowerCase()));
  const evidenceKindsMissing = entry.expect.evidenceKinds.filter(
    (kind) => !kinds.has(kind as never),
  );
  const toolsMissing = entry.expect.tools.filter((tool) => !tools.has(tool));
  return {
    id: entry.id,
    pass:
      failure === null &&
      answer !== null &&
      factsMissing.length === 0 &&
      evidenceKindsMissing.length === 0 &&
      toolsMissing.length === 0,
    factsMissing,
    evidenceKindsMissing,
    toolsMissing,
    failure,
  };
}

// A stand-in model for running the eval without a key: it calls the tools the entry expects,
// with the player of the entry, then answers by quoting the first result, citing what came back.
// It shows that the set, the tools and the checks work, not how good an answer is.
export function echoModel(entry: EvalEntry): ModelClient {
  let step = 0;
  return {
    model: 'echo',
    turn(request: ModelRequest): Promise<ModelTurn> {
      step += 1;
      if (step === 1 && entry.expect.tools.length > 0) {
        return Promise.resolve({
          kind: 'tool_calls',
          text: '',
          usage: SCRIPT_USAGE,
          calls: entry.expect.tools.map((name, i) => ({
            id: `echo-${i}`,
            name,
            input: inputFor(name, entry),
          })),
        });
      }
      const results = request.messages.flatMap((m) => (m.role === 'tool_results' ? m.results : []));
      const parsed = results
        .filter((r) => !r.isError)
        .map((r) => JSON.parse(r.content) as { result: unknown; cite: unknown[] });
      // Each cite entry reads "e7: Death 4:28"; the answer cites the ids.
      const cite = parsed
        .flatMap((p) => p.cite)
        .flatMap((c) =>
          typeof c === 'string' && /^e\d+:/.test(c) ? [c.slice(0, c.indexOf(':'))] : [],
        );
      return Promise.resolve({
        kind: 'final',
        usage: SCRIPT_USAGE,
        text: JSON.stringify({
          answer: `Echo: ${JSON.stringify(parsed[0]?.result ?? 'no tool result').slice(0, 700)}`,
          evidence: cite.slice(0, 8),
        }),
      });
    },
  };
}

function inputFor(tool: string, entry: EvalEntry): unknown {
  const player = entry.playerSlot ?? 0;
  switch (tool) {
    case 'teamfights':
    case 'objectives':
      return {};
    case 'patch_notes':
    case 'game_values':
      return { hero: String(player) };
    case 'compare_players':
      return { players: [player, player], stats: ['net_worth'] };
    default:
      return { player };
  }
}
