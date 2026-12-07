import { isFinalJobStatus, type MatchState, type MatchView } from '@dota-postgame/shared';
import type { ReactElement } from 'react';
import { dateTime } from '../format.ts';
import { GameSection } from './GameChart.tsx';
import { Lanes } from './Lanes.tsx';
import { MatchHeader } from './MatchHeader.tsx';
import { PatchChangesSection, usePatchChanges } from './PatchChanges.tsx';
import { PlayerPanel } from './PlayerPanel.tsx';
import { Positions } from './Positions.tsx';
import { Radar } from './Radar.tsx';
import { Scoreboard } from './Scoreboard.tsx';
import { Notice } from './States.tsx';

export interface ReportProps {
  state: MatchState & { match: MatchView };
  selectedSlot: number | null;
  onSelect: (slot: number) => void;
  onRetry: () => void;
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

export function Report({ state, selectedSlot, onSelect, onRetry }: ReportProps): ReactElement {
  const { match, metrics } = state;
  const full = metrics !== null && metrics.scope.applies;
  const changes = usePatchChanges(match.matchId, isFinalJobStatus(state.job.status));
  return (
    <article className="report">
      <MatchHeader match={match} />
      {full ? (
        <GameSection metrics={metrics} durationSeconds={match.durationSeconds} />
      ) : (
        <MissingNotice state={state} onRetry={onRetry} />
      )}
      <Scoreboard
        match={match}
        metrics={metrics}
        selectedSlot={full ? selectedSlot : null}
        onSelect={full ? onSelect : null}
      />
      {full ? <Lanes metrics={metrics} match={match} /> : null}
      {full ? <Positions metrics={metrics} match={match} /> : null}
      {metrics !== null && (full || metrics.radar.applies) ? <Radar metrics={metrics} /> : null}
      {isFinalJobStatus(state.job.status) ? (
        <PatchChangesSection match={match} loaded={changes} />
      ) : null}
      {full && selectedSlot !== null ? (
        <PlayerPanel
          match={match}
          metrics={metrics}
          slot={selectedSlot}
          onSelect={onSelect}
          patchChanges={changes}
        />
      ) : null}
    </article>
  );
}
