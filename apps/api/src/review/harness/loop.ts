import type { Evidence } from '@backtrack/shared';
import { z } from 'zod';
import { evidenceKey, runTool, toolSpecs, type ToolData } from '../tools/index.ts';
import type { CitationRegistry } from './citations.ts';
import {
  addUsage,
  ModelError,
  NO_USAGE,
  totalTokens,
  type HarnessMessage,
  type ModelClient,
  type ModelTurn,
  type ToolResultMessage,
  type Usage,
} from './model.ts';

export interface HarnessCaps {
  // Model turns, the forced last one included. A repair turn after it can add one more.
  maxSteps: number;
  // Every token of the run: input, output and cache.
  maxTokens: number;
  maxOutputTokens: number;
}

export const DEFAULT_CAPS: HarnessCaps = {
  maxSteps: 8,
  maxTokens: 150_000,
  maxOutputTokens: 16_000,
};

export interface ToolCallRecord {
  name: string;
  input: unknown;
  ok: boolean;
  resultChars: number;
  label: string | null;
}

export type HarnessOutcome = 'answered' | 'incomplete' | 'failed';

export interface HarnessResult<T> {
  outcome: HarnessOutcome;
  // Set unless the run failed.
  value: T | null;
  // Why the run failed, or which cap stopped it.
  reason: string | null;
  toolCalls: ToolCallRecord[];
  usage: Usage;
  // The usage of each model turn, in order.
  turnUsage: Usage[];
  steps: number;
  repaired: boolean;
  // Keys of every reference the context held or a tool returned.
  allowed: Set<string>;
  // The run's citation ids, to map an answer's ids back to references.
  citations: CitationRegistry;
  // Ids the answer cited that the run never showed, after the repair turn.
  unknownIds: string[];
}

export interface HarnessRun<T> {
  client: ModelClient;
  system: string;
  // The first user message: the match context, then the question if there is one.
  opening: string;
  openingEvidence: readonly Evidence[];
  // The registry the opening's ids came from; tool results add to it.
  citations: CitationRegistry;
  data: ToolData;
  outputSchema: Record<string, unknown>;
  validate: z.ZodType<T>;
  // The citation ids an answer holds, to check them against the registry.
  citedIds: (value: T) => string[];
  caps: HarnessCaps;
}

// The harness marks a capped answer incomplete itself, so the model is not asked to say so.
export const CAP_MESSAGE =
  'Stop calling tools now. Answer from what you already have, in the required format.';

export const REPEAT_MESSAGE =
  'This call was already made in this run with the same input, and its result is above.';

// After a repeated call: the model has what the tools give for this question.
export const WRAP_UP_MESSAGE =
  'You have what the tools can give for this question. Answer now from what you already have, in the required format.';

export const NOTHING_TO_CITE =
  'This result has no references to cite. Its figures may be stated without a citation; calling the tool again gives the same result.';

function repairMessage(issues: string): string {
  return `That answer does not match the required format: ${issues}. Answer again with corrected JSON only. Cite evidence by the ids shown in this conversation, such as "e3".`;
}

function issuesText(error: z.ZodError): string {
  return error.issues
    .slice(0, 6)
    .map((issue) => `${issue.path.map(String).join('.') || 'answer'}: ${issue.message}`)
    .join('; ');
}

function parse<T>(
  text: string,
  schema: z.ZodType<T>,
): { ok: true; value: T } | { ok: false; issues: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, issues: 'it is not JSON' };
  }
  const result = schema.safeParse(json);
  return result.success
    ? { ok: true, value: result.data }
    : { ok: false, issues: issuesText(result.error) };
}

// The tool loop: ask the model, run the tools it calls, and stop on a valid answer, a cap, or a
// failure. One repair turn on an answer that breaks the format. Tool errors go back to the model
// as text so it can correct the call.
export async function runHarness<T>(run: HarnessRun<T>): Promise<HarnessResult<T>> {
  const { client, caps, data } = run;
  const tools = toolSpecs();
  const messages: HarnessMessage[] = [{ role: 'user', text: run.opening }];
  const { citations } = run;
  const allowed = new Set(run.openingEvidence.map(evidenceKey));
  const toolCalls: ToolCallRecord[] = [];
  let unknownIds: string[] = [];
  // Tool calls that ran, by name and input.
  const made = new Set<string>();
  let usage = NO_USAGE;
  const turnUsage: Usage[] = [];
  let steps = 0;
  let repaired = false;

  const result = (
    outcome: HarnessOutcome,
    value: T | null,
    reason: string | null,
  ): HarnessResult<T> => ({
    outcome,
    value,
    reason,
    toolCalls,
    usage,
    turnUsage,
    steps,
    repaired,
    allowed,
    citations,
    unknownIds,
  });

  const ask = async (toolChoice: 'auto' | 'none'): Promise<ModelTurn> => {
    steps += 1;
    const turn = await client.turn({
      system: run.system,
      messages,
      tools,
      outputSchema: run.outputSchema,
      toolChoice,
      maxOutputTokens: caps.maxOutputTokens,
    });
    usage = addUsage(usage, turn.usage);
    turnUsage.push(turn.usage);
    return turn;
  };

  // Handles a final answer: the value when it is valid, else one repair turn is asked for. Ids the
  // run never showed count as a format problem for the repair; after it they are dropped.
  const finish = (
    turn: Extract<ModelTurn, { kind: 'final' }>,
  ): { value: T } | { retry: true } | { fail: string } => {
    const parsed = parse(turn.text, run.validate);
    const unknown = parsed.ok ? run.citedIds(parsed.value).filter((id) => !citations.has(id)) : [];
    if (parsed.ok && (unknown.length === 0 || repaired)) {
      unknownIds = [...new Set(unknown)];
      return { value: parsed.value };
    }
    const issues = parsed.ok
      ? `evidence cites ids this conversation never showed: ${[...new Set(unknown)].slice(0, 8).join(', ')}`
      : parsed.issues;
    if (repaired) {
      return { fail: `the answer did not match the format after one repair: ${issues}` };
    }
    repaired = true;
    messages.push({ role: 'assistant', calls: [], text: turn.text, raw: turn.raw });
    messages.push({ role: 'user', text: repairMessage(issues) });
    return { retry: true };
  };

  try {
    let capped: string | null = null;
    let repeated = false;
    for (;;) {
      if (steps >= caps.maxSteps - 1) {
        capped = `the step limit of ${caps.maxSteps} model turns was reached`;
        break;
      }
      if (totalTokens(usage) >= caps.maxTokens) {
        capped = `the token limit of ${caps.maxTokens} was reached`;
        break;
      }
      const turn = await ask('auto');
      if (turn.kind === 'stopped') return result('failed', null, turn.reason);
      if (turn.kind === 'final') {
        const done = finish(turn);
        if ('value' in done) return result('answered', done.value, null);
        if ('fail' in done) return result('failed', null, done.fail);
        // The repair turn comes next, without tools: the research is done, so the step cap does
        // not apply to it and a repaired answer is complete.
        const repair = await ask('none');
        if (repair.kind === 'stopped') return result('failed', null, repair.reason);
        if (repair.kind !== 'final') {
          return result('failed', null, 'the model called a tool instead of repairing its answer');
        }
        const again = finish(repair);
        if ('value' in again) return result('answered', again.value, null);
        return result('failed', null, 'fail' in again ? again.fail : 'the repair did not finish');
      }
      messages.push({ role: 'assistant', calls: turn.calls, text: turn.text, raw: turn.raw });
      const results: ToolResultMessage[] = turn.calls.map((call) => {
        // The same call again gets a pointer to its first result, not a second copy: a model
        // that repeats a call is looking for something the result does not hold.
        const callKey = `${call.name}|${JSON.stringify(call.input)}`;
        if (made.has(callKey)) {
          repeated = true;
          toolCalls.push({
            name: call.name,
            input: call.input,
            ok: true,
            resultChars: 0,
            label: null,
          });
          return { callId: call.id, content: REPEAT_MESSAGE, isError: false };
        }
        const ran = runTool(call.name, call.input, data);
        toolCalls.push({
          name: call.name,
          input: call.input,
          ok: ran.ok,
          resultChars: ran.resultChars,
          label: ran.label,
        });
        if (!ran.ok) return { callId: call.id, content: ran.content, isError: true };
        made.add(callKey);
        for (const item of ran.evidence) allowed.add(evidenceKey(item));
        const cite = JSON.stringify(ran.evidence.map((e) => citations.cite(e)));
        return {
          callId: call.id,
          content:
            ran.evidence.length === 0
              ? `{"result":${ran.content},"cite":[],"citeNote":${JSON.stringify(NOTHING_TO_CITE)}}`
              : `{"result":${ran.content},"cite":${cite}}`,
          isError: false,
        };
      });
      messages.push({ role: 'tool_results', results });
      if (repeated) break;
    }

    // One last turn without tools, for an answer from what is known: after a cap the answer is
    // incomplete; after a repeated call the model had what the tools give, so it is complete.
    const why = capped ?? 'the model repeated a call';
    messages.push({ role: 'user', text: capped === null ? WRAP_UP_MESSAGE : CAP_MESSAGE });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const turn = await ask('none');
      if (turn.kind !== 'final') {
        return result('failed', null, `${why}, and no answer came after it`);
      }
      const done = finish(turn);
      if ('value' in done) {
        return capped === null
          ? result('answered', done.value, null)
          : result('incomplete', done.value, capped);
      }
      if ('fail' in done) return result('failed', null, done.fail);
    }
    return result('failed', null, `${why}, and no valid answer came after it`);
  } catch (error) {
    const reason =
      error instanceof ModelError
        ? error.message
        : `the run failed: ${error instanceof Error ? error.message : String(error)}`;
    return result('failed', null, reason);
  }
}

// The JSON schema of a final answer as the model's structured output accepts it: objects closed,
// oneOf as anyOf, and the length, count and range constraints the grammar cannot take moved into
// the description, as the SDK helpers do, so the model knows them (zod checks them afterwards).
export function outputSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { io: 'output', unrepresentable: 'any' });
  const DROP = new Set(['$schema', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'format']);
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (typeof node !== 'object' || node === null) return node;
    const record = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      if (DROP.has(key) || LIMITS.has(key)) continue;
      out[key === 'oneOf' ? 'anyOf' : key] = walk(value);
    }
    const limits = limitsText(record);
    if (limits !== null) {
      const own = typeof out.description === 'string' ? `${out.description} ` : '';
      out.description = `${own}${limits}`;
    }
    if (out.type === 'object') out.additionalProperties = false;
    return out;
  };
  return walk(json) as Record<string, unknown>;
}

const LIMITS = new Set([
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'minItems',
  'maxItems',
  'pattern',
]);

// The limits of one schema node in words, such as "At most 800 characters."
function limitsText(node: Record<string, unknown>): string | null {
  const num = (key: string) => (typeof node[key] === 'number' ? node[key] : null);
  const parts: string[] = [];
  const maxLength = num('maxLength');
  if (maxLength !== null) parts.push(`At most ${maxLength} characters.`);
  const [minItems, maxItems] = [num('minItems'), num('maxItems')];
  if (minItems !== null && maxItems !== null) parts.push(`${minItems} to ${maxItems} items.`);
  else if (maxItems !== null) parts.push(`At most ${maxItems} items.`);
  else if (minItems !== null && minItems > 0) parts.push(`At least ${minItems} items.`);
  const [minimum, maximum] = [num('minimum'), num('maximum')];
  if (minimum !== null && maximum !== null) parts.push(`From ${minimum} to ${maximum}.`);
  if (typeof node.pattern === 'string' && /e\\d/.test(node.pattern))
    parts.push('An id such as e12.');
  return parts.length === 0 ? null : parts.join(' ');
}
