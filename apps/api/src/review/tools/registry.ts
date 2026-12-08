import type { Evidence } from '@backtrack/shared';
import { z } from 'zod';
import { TOOLS, type ToolDefinition } from './catalog.ts';
import { clock, playerList, ToolInputError, type ToolData } from './data.ts';

// A tool as the model sees it.
export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

// A result past this many characters is cut; every tool caps its rows first, so this is a guard.
export const MAX_RESULT_CHARS = 8000;

export type ToolRun =
  | { ok: true; content: string; evidence: Evidence[]; label: string; resultChars: number }
  // The text goes back to the model so it can correct the call.
  | { ok: false; content: string; label: string | null; resultChars: number };

export function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<
    string,
    unknown
  >;
  delete json.$schema;
  return json;
}

export function toolSpecs(): ToolSpec[] {
  return TOOLS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: jsonSchemaOf(tool.input as z.ZodType),
  }));
}

export const TOOL_NAMES: readonly string[] = TOOLS.map((tool) => tool.name);

function issuesText(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.map(String).join('.') || 'input'}: ${issue.message}`)
    .join('; ');
}

// Runs one tool call: checks the name and the input, and returns the result as JSON text, or an
// error the model can act on. Pure apart from reading the data.
export function runTool(name: string, input: unknown, data: ToolData): ToolRun {
  const tool = TOOLS.find((t) => t.name === name) as ToolDefinition<unknown> | undefined;
  if (tool === undefined) {
    const content = `Unknown tool "${String(name).slice(0, 40)}". The tools are: ${TOOL_NAMES.join(', ')}.`;
    return { ok: false, content, label: null, resultChars: content.length };
  }
  const parsed = tool.input.safeParse(input);
  if (!parsed.success) {
    const content = `Invalid input for ${tool.name}: ${issuesText(parsed.error)}. Players are: ${playerList(data)}.`;
    return { ok: false, content, label: null, resultChars: content.length };
  }
  try {
    const output = tool.run(parsed.data, data);
    let content = JSON.stringify(output.result);
    if (content.length > MAX_RESULT_CHARS) {
      content = `${content.slice(0, MAX_RESULT_CHARS)}... [cut at ${MAX_RESULT_CHARS} characters]`;
    }
    return {
      ok: true,
      content,
      evidence: output.evidence,
      label: tool.label(parsed.data, data),
      resultChars: content.length,
    };
  } catch (error) {
    if (error instanceof ToolInputError) {
      return { ok: false, content: error.message, label: null, resultChars: error.message.length };
    }
    throw error;
  }
}

export { clock };
