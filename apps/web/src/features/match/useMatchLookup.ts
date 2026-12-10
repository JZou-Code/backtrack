import { isFinalJobStatus, type MatchState } from '@backtrack/shared';
import { useEffect, useState } from 'react';
import {
  ApiUnreachableError,
  getMatch,
  isBadRequest,
  isConflict,
  isLimited,
  isNotFound,
  retryMatch,
  submitMatch,
  useFetch,
} from '../../api/index.ts';
import type { Lookup, LookupMode } from './lookup.ts';
import { useSchedule } from './schedule.tsx';

export const POLL_INTERVAL_MS = 3000;

export interface LookupRequest {
  // A new number asks again, even for the same match.
  id: number;
  mode: LookupMode;
}

function failed(matchId: number, mode: LookupMode, error: unknown): Lookup {
  if (isNotFound(error)) return { kind: 'not_submitted', matchId };
  if (isLimited(error)) {
    return {
      kind: 'limited',
      matchId,
      message: error.message,
      retryAfterSeconds: error.retryAfterSeconds,
    };
  }
  if (isBadRequest(error) && error instanceof Error) {
    return { kind: 'invalid', message: error.message };
  }
  if (error instanceof ApiUnreachableError) return { kind: 'unreachable', matchId };
  return {
    kind: 'error',
    matchId,
    message: error instanceof Error ? error.message : `${mode} failed: ${String(error)}`,
  };
}

interface Held {
  key: string;
  lookup: Lookup;
}

// Opens, submits or retries the match, then asks again POLL_INTERVAL_MS after each answer until the
// job is final. One request at a time: the next is scheduled only when an answer has come. Stops on
// unmount and when the match or the request changes.
export function useMatchLookup(matchId: number | null, request: LookupRequest): Lookup {
  const fetch = useFetch();
  const schedule = useSchedule();
  const key = `${matchId}:${request.id}`;
  const { mode } = request;
  const [held, setHeld] = useState<Held | null>(null);

  useEffect(() => {
    if (matchId === null) return;
    const id = matchId;
    const controller = new AbortController();
    const options = { fetch, signal: controller.signal };
    let cancel: (() => void) | undefined;
    let last: MatchState | null = null;

    const hold = (lookup: Lookup) => setHeld({ key, lookup });

    const show = (state: MatchState, notice: string | null) => {
      last = state;
      hold({ kind: 'loaded', matchId: id, state, unreachable: false, notice });
      if (!isFinalJobStatus(state.job.status)) cancel = schedule(poll, POLL_INTERVAL_MS);
    };

    async function load(call: () => Promise<MatchState>): Promise<void> {
      try {
        const state = await call();
        if (!controller.signal.aborted) show(state, null);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (isConflict(error)) {
          const notice = `It cannot be tried again yet: ${error.message}.`;
          try {
            const state = await getMatch(id, options);
            if (!controller.signal.aborted) show(state, notice);
          } catch (again) {
            if (!controller.signal.aborted) hold(failed(id, mode, again));
          }
          return;
        }
        if (last !== null && error instanceof ApiUnreachableError) {
          hold({ kind: 'loaded', matchId: id, state: last, unreachable: true, notice: null });
          cancel = schedule(poll, POLL_INTERVAL_MS);
          return;
        }
        hold(failed(id, mode, error));
      }
    }

    function poll(): void {
      void load(() => getMatch(id, options));
    }

    if (mode === 'open') void load(() => getMatch(id, options));
    else if (mode === 'retry') void load(() => retryMatch(id, options));
    else void load(() => submitMatch(id, options));
    return () => {
      controller.abort();
      cancel?.();
    };
  }, [matchId, key, mode, fetch, schedule]);

  if (matchId === null) return { kind: 'idle' };
  if (held?.key !== key) return { kind: 'submitting', matchId, mode };
  return held.lookup;
}
