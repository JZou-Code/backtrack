import type { DraftEntry, MatchView, PlayerView, Side } from '@backtrack/shared';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { clock, playedOn, sentence } from '../format.ts';
import { GameImage, initials } from '../GameImage.tsx';
import { heroPortrait } from '../images.ts';
import { sideName, winningSide } from '../model/index.ts';
import { BanStrip } from './BanStrip.tsx';

function Team({ match, side }: { match: MatchView; side: Side }): ReactElement {
  const players = match.players.filter((player: PlayerView) => player.side === side);
  const won = winningSide(match) === side;
  return (
    <div className={`team team-${side}`}>
      <p className="team-name">
        <span className={`swatch swatch-${side}`} aria-hidden="true" />
        {sideName(side)}
        {won ? <span className="team-result">won</span> : null}
      </p>
      {players.length === 0 ? <p className="reason">No players on this side.</p> : null}
      <ul className="portraits" aria-label={`${sideName(side)} heroes`}>
        {players.map((player) => (
          <li key={player.playerSlot}>
            <GameImage
              src={heroPortrait(match.images, player.heroId)}
              alt=""
              width={88}
              height={50}
              fallback={initials(player.heroName)}
            />
            <span className="portrait-name">{player.heroName}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// bans: the match's bans when the page shows no draft board, as one quiet line under the teams.
export function MatchHeader({
  match,
  bans = [],
}: {
  match: MatchView;
  bans?: readonly DraftEntry[];
}): ReactElement {
  const winner = winningSide(match);
  const { score } = match;
  return (
    <header className={`match-head match-head-${winner}`} aria-labelledby="match-result">
      <div className="match-title">
        <h1 id="match-result">{sideName(winner)} won</h1>
        <dl className="match-facts">
          <div>
            <dt>Duration</dt>
            <dd>{clock(match.durationSeconds)}</dd>
          </div>
          <div>
            <dt>Mode</dt>
            <dd>{sentence(match.gameMode.name)}</dd>
          </div>
          <div>
            <dt>Patch</dt>
            <dd>
              {match.patchNumber === null ? (
                'not known'
              ) : (
                <Link to={`/patches/${match.patchNumber}`}>{match.patchNumber}</Link>
              )}
            </dd>
          </div>
          <div>
            <dt>Played</dt>
            <dd>{playedOn(match.startTime)}</dd>
          </div>
          <div>
            <dt>Match</dt>
            <dd>{match.matchId}</dd>
          </div>
        </dl>
      </div>
      <div className="faceoff">
        <Team match={match} side="radiant" />
        <p
          className="score"
          aria-label={`Kills: Radiant ${score.radiant}, Dire ${score.dire}${score.source === 'player_kills' ? ', summed from player kills' : ''}`}
        >
          <span className="score-value">{score.radiant}</span>
          <span className="score-label">
            kills
            {score.source === 'player_kills' ? (
              <span className="score-note">from players</span>
            ) : null}
          </span>
          <span className="score-value">{score.dire}</span>
        </p>
        <Team match={match} side="dire" />
      </div>
      <BanStrip bans={bans} images={match.images} />
    </header>
  );
}
