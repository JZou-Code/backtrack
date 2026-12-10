import { Draft, GameNotes } from './Draft.tsx';
import { Wards } from './Wards.tsx';
import {
  isFinalJobStatus,
  type Evidence,
  type MatchState,
  type MatchView,
  type ReviewResponse,
} from '@backtrack/shared';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { getReview, useApi, type Loaded } from '../../../api/index.ts';
import { dateTime } from '../format.ts';
import {
  BackToReview,
  evidenceTokens,
  jumpTo,
  jumpView,
  pointSpan,
  prefersReducedMotion,
  returnToChip,
  ReviewSection,
} from '../review/index.ts';
import { GameSection, type ChartReview } from './GameChart.tsx';
import { Lanes } from './Lanes.tsx';
import { MatchHeader } from './MatchHeader.tsx';
import { headerBans } from './BanStrip.tsx';
import { PatchChangesSection, usePatchChanges } from './PatchChanges.tsx';
import { PlayerPanel } from './PlayerPanel.tsx';
import { Positions } from './Positions.tsx';
import { Radar } from './Radar.tsx';
import { Scoreboard } from './Scoreboard.tsx';
import { Notice } from './States.tsx';
import { POLL_INTERVAL_MS } from '../useMatchLookup.ts';

export interface ReportProps {
  state: MatchState & { match: MatchView };
  // The player shown in the player panel: the one in the address, else a default.
  selectedSlot: number | null;
  // The player named in the address only: the hero the reader says they were.
  chosenSlot?: number | null;
  onSelect: (slot: number) => void;
  onRetry: () => void;
  // How often a review a model is writing is asked for again.
  pollIntervalMs?: number;
}

// Loads the review once the job has ended and the metrics are there; null before that.
// attempt: raised to ask again after a failure. While a model run writes the review, it is asked
// for again every pollMs.
export function useReview(
  matchId: number,
  playerSlot: number | null,
  ready: boolean,
  attempt = 0,
  pollMs = POLL_INTERVAL_MS,
): Loaded<ReviewResponse> | null {
  const [poll, setPoll] = useState(0);
  const loaded = useApi(
    ready ? `review:${matchId}:${playerSlot ?? 'match'}:${attempt}:${poll}` : null,
    (options) => getReview(matchId, playerSlot, options),
  );
  const running = loaded.status === 'ok' && loaded.data.status === 'running';
  useEffect(() => {
    if (!running) return undefined;
    const timer = setTimeout(() => setPoll((count) => count + 1), pollMs);
    return () => clearTimeout(timer);
  }, [running, poll, pollMs]);
  return ready ? loaded : null;
}

interface Jump {
  evidence: Evidence;
  chipId: string;
  // Counts jumps, so a second jump to the same place runs again.
  key: number;
}

function focusElement(element: Element | null): void {
  if (!(element instanceof HTMLElement || element instanceof SVGElement)) return;
  element.scrollIntoView?.({
    block: 'center',
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
  });
  element.focus({ preventScroll: true });
}

function MissingNotice({
  state,
  onRetry,
}: {
  state: MatchState;
  onRetry: () => void;
}): ReactElement {
  const { job, metrics } = state;
  if (job.status === 'done_unparsed' && job.parseNotRequested) {
    return (
      <Notice title="Parsing was not requested">
        <p>
          {`${(job.lastError ?? 'parsing was not requested').replace(/^p/, 'P')}.`} OpenDota has not
          parsed this replay, so there is no lead chart, lane comparison or player detail; the basic
          data is below.
        </p>
        {job.retry?.allowed === true ? (
          <p>
            <button type="button" className="button" onClick={onRetry}>
              Ask for the parse again
            </button>
          </p>
        ) : job.retry?.retryAt === null || job.retry === null ? null : (
          <p>It can be asked for again from {dateTime(job.retry.retryAt)}.</p>
        )}
      </Notice>
    );
  }
  if (job.status === 'queued' || job.status === 'parse_requested') {
    return (
      <Notice title="Waiting for OpenDota to parse the replay" working>
        <p>
          OpenDota is parsing the replay. This can take a few minutes. Checks so far: {job.attempts}
          . This page asks again every 3 seconds; the lead chart, lanes and player detail appear
          when the parse is done.
        </p>
      </Notice>
    );
  }
  if (job.status === 'done_unparsed') {
    return (
      <Notice title="Only the basic data">
        <p>
          OpenDota did not parse this match, so there is no lead chart, lane comparison or player
          detail. Reason: {job.lastError ?? 'none given'}.
        </p>
      </Notice>
    );
  }
  if (metrics !== null && !metrics.scope.applies) {
    return (
      <Notice title="Only the basic data">
        <p>
          The lead chart, lanes and player detail are for standard 5v5 games. This match is left
          out: {metrics.scope.reason}.
        </p>
      </Notice>
    );
  }
  return (
    <Notice title="Metrics not ready">
      <p>The metrics for this match have not been computed yet.</p>
    </Notice>
  );
}

export function Report({
  state,
  selectedSlot,
  chosenSlot = null,
  onSelect,
  onRetry,
  pollIntervalMs = POLL_INTERVAL_MS,
}: ReportProps): ReactElement {
  const { match, metrics } = state;
  const full = metrics !== null && metrics.scope.applies;
  const final = isFinalJobStatus(state.job.status);
  const changes = usePatchChanges(match.matchId, final);
  const [attempt, setAttempt] = useState(0);
  const review = useReview(
    match.matchId,
    chosenSlot,
    final && metrics !== null,
    attempt,
    pollIntervalMs,
  );
  // The turning point in focus: the one under the pointer, else the one with keyboard focus.
  const [pointed, setPointed] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const active = pointed ?? focused;
  const setActive = useCallback((index: number | null, by: 'pointer' | 'focus') => {
    if (by === 'pointer') setPointed(index);
    else setFocused(index);
  }, []);
  const [jump, setJump] = useState<Jump | null>(null);
  const [returnChip, setReturnChip] = useState<string | null>(null);

  useEffect(() => {
    if (jump !== null) jumpTo(evidenceTokens(jump.evidence));
  }, [jump]);

  const onJump = useCallback((evidence: Evidence, chipId: string) => {
    setJump((last) => ({ evidence, chipId, key: (last?.key ?? 0) + 1 }));
    setReturnChip(chipId);
  }, []);
  const onBack = useCallback(() => {
    if (returnChip !== null) returnToChip(returnChip, prefersReducedMotion());
    setReturnChip(null);
    setJump(null);
  }, [returnChip]);

  const points =
    review?.status === 'ok' && review.data.status === 'ready'
      ? review.data.review.turningPoints
      : [];
  const view = jump === null ? null : jumpView(jump.evidence);
  const chartReview: ChartReview = {
    marks: points.map((point, index) => ({
      number: index + 1,
      at: point.time.from,
      ...pointSpan(point),
      favoured: point.favoured,
      title: point.title,
    })),
    active,
    onActive: setActive,
    onOpen: (index) => focusElement(document.getElementById(`turning-point-${index + 1}`)),
    range: view?.range ?? null,
    rangeKey: jump?.key ?? 0,
  };
  const radarSlot = view?.radarSlot ?? null;

  return (
    <article className="report">
      <MatchHeader match={match} bans={headerBans(metrics, match)} />
      {metrics === null ? null : <Draft metrics={metrics} match={match} />}
      {metrics === null ? null : <GameNotes metrics={metrics} />}
      {full ? (
        <GameSection
          metrics={metrics}
          durationSeconds={match.durationSeconds}
          review={chartReview}
        />
      ) : (
        <MissingNotice state={state} onRetry={onRetry} />
      )}
      <ReviewSection
        onRetry={() => setAttempt((n) => n + 1)}
        match={match}
        loaded={review}
        chosen={chosenSlot}
        onChoose={onSelect}
        active={active}
        onActive={setActive}
        onShowOnChart={(index) =>
          focusElement(document.querySelector(`[data-turn="${index + 1}"]`))
        }
        onJump={onJump}
      />
      <Scoreboard
        match={match}
        metrics={metrics}
        selectedSlot={full ? selectedSlot : null}
        onSelect={full ? onSelect : null}
      />
      {full ? <Lanes metrics={metrics} match={match} /> : null}
      {full ? <Positions metrics={metrics} match={match} /> : null}
      {full ? <Wards metrics={metrics} /> : null}
      {metrics !== null && (full || metrics.radar.applies) ? (
        <Radar
          key={radarSlot === null ? 'radar' : `radar-${jump?.key ?? 0}`}
          metrics={metrics}
          preferred={radarSlot ?? chosenSlot}
        />
      ) : null}
      {final ? <PatchChangesSection match={match} loaded={changes} /> : null}
      {full && selectedSlot !== null ? (
        <PlayerPanel
          match={match}
          metrics={metrics}
          slot={selectedSlot}
          onSelect={onSelect}
          patchChanges={changes}
        />
      ) : null}
      <BackToReview chipId={returnChip} onBack={onBack} />
    </article>
  );
}
