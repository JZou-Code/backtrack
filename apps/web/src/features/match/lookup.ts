import { MAX_MATCH_ID, type MatchState } from '@dota-postgame/shared';

export const INVALID_ID = `A match id is a whole number from 1 to ${MAX_MATCH_ID.toLocaleString('en-US')}.`;

export type MatchIdInput = { ok: true; matchId: number } | { ok: false; message: string };

export function parseMatchIdInput(text: string): MatchIdInput {
  const trimmed = text.trim();
  if (!/^\d{1,12}$/.test(trimmed)) return { ok: false, message: INVALID_ID };
  const matchId = Number(trimmed);
  if (matchId < 1 || matchId > MAX_MATCH_ID) return { ok: false, message: INVALID_ID };
  return { ok: true, matchId };
}

// open: a link or the address named the match; it is only read. submit: the visitor pressed Look
// up; a match nobody has looked up is fetched. retry: the visitor asked for a failed match again.
export type LookupMode = 'open' | 'submit' | 'retry';

export type Lookup =
  | { kind: 'idle' }
  | { kind: 'invalid'; message: string }
  | { kind: 'submitting'; matchId: number; mode: LookupMode }
  // notice: what the API said when a retry was refused.
  | {
      kind: 'loaded';
      matchId: number;
      state: MatchState;
      unreachable: boolean;
      notice: string | null;
    }
  // A link to a match nobody has looked up: nothing is fetched until the visitor asks.
  | { kind: 'not_submitted'; matchId: number }
  | { kind: 'limited'; matchId: number; message: string; retryAfterSeconds: number | null }
  | { kind: 'unreachable'; matchId: number }
  | { kind: 'error'; matchId: number; message: string };

// The words the live region says for each state.
export function statusText(lookup: Lookup): string {
  switch (lookup.kind) {
    case 'idle':
      return 'Enter a match id to see its review.';
    case 'invalid':
      return lookup.message;
    case 'submitting':
      return lookup.mode === 'open'
        ? `Opening match ${lookup.matchId}.`
        : `Sending match ${lookup.matchId}.`;
    case 'not_submitted':
      return `Match ${lookup.matchId} has not been looked up yet. Press Look up to fetch it from OpenDota.`;
    case 'limited':
      return lookup.message;
    case 'unreachable':
      return 'The API cannot be reached. Start it with npm run dev and try again.';
    case 'error':
      return `The API failed: ${lookup.message}`;
    case 'loaded':
      return `${jobText(lookup.matchId, lookup.state)}${
        lookup.notice === null ? '' : ` ${lookup.notice}`
      }${lookup.unreachable ? ' The API cannot be reached right now; trying again.' : ''}`;
  }
}

function jobText(matchId: number, state: MatchState): string {
  const { job } = state;
  switch (job.status) {
    case 'queued':
      return `Match ${matchId} is queued. It will be fetched from OpenDota shortly.`;
    case 'parse_requested':
      return `OpenDota is parsing the replay. This can take a few minutes. Checks so far: ${job.attempts}.`;
    case 'done':
      return `Match ${matchId} is done.`;
    case 'done_unparsed':
      return job.parseNotRequested
        ? `Match ${matchId} has only its basic data: ${job.lastError ?? 'parsing was not requested'}.`
        : `OpenDota did not parse match ${matchId}, so only the basic data is shown. Reason: ${job.lastError ?? 'none given'}`;
    case 'failed':
      return job.matchNotFound
        ? `OpenDota has no match with id ${matchId}.`
        : `Match ${matchId} could not be processed: ${job.lastError ?? 'no reason given'}`;
  }
}
