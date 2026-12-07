import { MAX_MATCH_ID, type SubmitMatchRequest } from '@dota-postgame/shared';
import { z } from 'zod';

export const MATCH_ID_MESSAGE = `matchId must be a whole number from 1 to ${MAX_MATCH_ID}`;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const matchIdSchema = z.number().int().min(1).max(MAX_MATCH_ID);

const submitBodySchema = z.object({ matchId: matchIdSchema });

export function parseSubmitBody(raw: unknown): Parsed<SubmitMatchRequest> {
  const result = submitBodySchema.safeParse(raw);
  return result.success ? { ok: true, value: result.data } : { ok: false, error: MATCH_ID_MESSAGE };
}

// A path parameter is text. Only plain digits are read, so 1e3, 0x10 and 12.0 are refused.
export function parseMatchIdParam(raw: string): Parsed<number> {
  if (!/^\d{1,12}$/.test(raw)) return { ok: false, error: MATCH_ID_MESSAGE };
  const result = matchIdSchema.safeParse(Number(raw));
  return result.success ? { ok: true, value: result.data } : { ok: false, error: MATCH_ID_MESSAGE };
}
