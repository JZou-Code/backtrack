import type { JobView, MatchState, MatchView } from '@backtrack/shared';
import { useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router';
import { Layout } from '../../Layout.tsx';
import { dateTime } from './format.ts';
import { LookupForm, type LookupFormProps } from './LookupForm.tsx';
import { parseMatchIdInput, statusText, type Lookup, type LookupMode } from './lookup.ts';
import { chooseSlot } from './model/index.ts';
import { chosenSlot } from './review/index.ts';
import { Report } from './sections/Report.tsx';
import { FormState, Landing, LimitedState, StatusBlock } from './sections/States.tsx';
import { POLL_INTERVAL_MS, useMatchLookup } from './useMatchLookup.ts';

export interface MatchPageProps {
  pollIntervalMs?: number;
}

function hasMatch(state: MatchState): state is MatchState & { match: MatchView } {
  return state.match !== null;
}

// The button, or when it can be pressed, for a job the retry rule covers.
function RetryAction({ job, onRetry }: { job: JobView; onRetry: () => void }): ReactElement | null {
  if (job.retry === null) return null;
  if (job.retry.allowed) {
    return (
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    );
  }
  return job.retry.retryAt === null ? null : (
    <p>It can be tried again from {dateTime(job.retry.retryAt)}.</p>
  );
}

function View({
  lookup,
  form,
  reload,
  retry,
  playerParam,
  onSelect,
  pollIntervalMs,
}: {
  lookup: Lookup;
  form: LookupFormProps;
  reload: () => void;
  retry: () => void;
  playerParam: string | null;
  onSelect: (slot: number) => void;
  pollIntervalMs: number;
}): ReactElement {
  const tryAgain = (
    <button type="button" onClick={reload}>
      Try again
    </button>
  );
  switch (lookup.kind) {
    case 'idle':
    case 'invalid':
      return <Landing form={form} />;
    case 'submitting':
      return (
        <StatusBlock
          tone="working"
          title={
            lookup.mode === 'open'
              ? `Opening match ${lookup.matchId}`
              : `Looking up match ${lookup.matchId}`
          }
        >
          <p>
            {lookup.mode === 'open'
              ? 'Reading what is stored for this match.'
              : 'Asking the API for this match.'}
          </p>
        </StatusBlock>
      );
    case 'not_submitted':
      return <FormState matchId={lookup.matchId} form={form} />;
    case 'limited':
      return <LimitedState message={lookup.message} retryAfterSeconds={lookup.retryAfterSeconds} />;
    case 'unreachable':
      return (
        <StatusBlock tone="problem" title="The API is not answering" action={tryAgain}>
          <p>Start it with npm run dev in the project folder, then try again.</p>
        </StatusBlock>
      );
    case 'error':
      return (
        <StatusBlock tone="problem" title="The API failed" action={tryAgain}>
          <p>It answered: {lookup.message}</p>
        </StatusBlock>
      );
    case 'loaded': {
      const { state, matchId, notice } = lookup;
      const { job } = state;
      if (job.status === 'failed') {
        return (
          <StatusBlock
            tone="problem"
            title={
              job.matchNotFound
                ? `OpenDota has no match with id ${matchId}`
                : `Match ${matchId} could not be processed`
            }
            action={<RetryAction job={job} onRetry={retry} />}
          >
            {job.matchNotFound ? (
              <p>
                Check the id. A match that ended a moment ago can be missing from OpenDota for a
                while, so it can be asked again a day after the last try.
              </p>
            ) : (
              <p>Reason: {job.lastError ?? 'none given'}</p>
            )}
            {notice === null ? null : <p className="status-notice">{notice}</p>}
          </StatusBlock>
        );
      }
      if (!hasMatch(state)) {
        return (
          <StatusBlock tone="working" title={`Match ${matchId} is queued`}>
            <p>It will be fetched from OpenDota shortly. This page asks again every 3 seconds.</p>
          </StatusBlock>
        );
      }
      return (
        <>
          {lookup.unreachable ? (
            <p className="banner">
              The API is not answering right now. The page keeps what it has and tries again.
            </p>
          ) : null}
          {notice === null ? null : <p className="banner">{notice}</p>}
          <Report
            state={state}
            selectedSlot={chooseSlot(playerParam, state.match)}
            chosenSlot={chosenSlot(
              playerParam,
              state.match.players.map((player) => player.playerSlot),
            )}
            onSelect={onSelect}
            onRetry={retry}
            pollIntervalMs={pollIntervalMs}
          />
        </>
      );
    }
  }
}

interface Request {
  id: number;
  mode: LookupMode;
  // The match the request was made for. A match reached any other way is only opened.
  matchId: number | null;
}

export function MatchPage({ pollIntervalMs = POLL_INTERVAL_MS }: MatchPageProps): ReactElement {
  const [params, setParams] = useSearchParams();
  const fromUrl = params.get('match');
  const parsedUrl = fromUrl === null ? null : parseMatchIdInput(fromUrl);
  const [input, setInput] = useState(fromUrl ?? '');
  const [seenUrl, setSeenUrl] = useState(fromUrl);
  const [formError, setFormError] = useState<string | null>(null);
  const [request, setRequest] = useState<Request>({ id: 0, mode: 'open', matchId: null });
  if (seenUrl !== fromUrl) {
    setSeenUrl(fromUrl);
    setInput(fromUrl ?? '');
    setFormError(null);
  }

  const matchId = parsedUrl?.ok === true ? parsedUrl.matchId : null;
  const mode: LookupMode = request.matchId === matchId ? request.mode : 'open';
  const fetched = useMatchLookup(matchId, { id: request.id, mode }, pollIntervalMs);
  const urlError = parsedUrl !== null && !parsedUrl.ok ? parsedUrl.message : null;
  const apiError = fetched.kind === 'invalid' ? fetched.message : null;
  const error = formError ?? urlError ?? apiError;
  const lookup: Lookup = urlError === null ? fetched : { kind: 'invalid', message: urlError };

  const ask = (next: LookupMode, id: number) =>
    setRequest((current) => ({ id: current.id + 1, mode: next, matchId: id }));

  const form: LookupFormProps = {
    value: input,
    onChange: setInput,
    onSubmit: () => {
      const parsed = parseMatchIdInput(input);
      if (!parsed.ok) {
        setFormError(parsed.message);
        return;
      }
      setFormError(null);
      setParams({ match: String(parsed.matchId) });
      ask('submit', parsed.matchId);
    },
    error,
    busy: lookup.kind === 'submitting',
  };
  const formInPage =
    lookup.kind === 'idle' || lookup.kind === 'invalid' || lookup.kind === 'not_submitted';

  return (
    <Layout extra={formInPage ? null : <LookupForm {...form} compact />}>
      <p role="status" aria-live="polite" className="visually-hidden">
        {formError ?? statusText(lookup)}
      </p>
      <View
        lookup={lookup}
        form={form}
        reload={() => {
          if (matchId !== null) ask(mode === 'retry' ? 'open' : mode, matchId);
        }}
        retry={() => {
          if (matchId !== null) ask('retry', matchId);
        }}
        playerParam={params.get('player')}
        pollIntervalMs={pollIntervalMs}
        onSelect={(slot) =>
          setParams(
            (current) => {
              const next = new URLSearchParams(current);
              next.set('player', String(slot));
              return next;
            },
            { replace: true },
          )
        }
      />
    </Layout>
  );
}
