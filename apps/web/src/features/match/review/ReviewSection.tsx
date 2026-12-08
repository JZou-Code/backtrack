import { HelpHeading } from '../../../components/index.ts';
import { isCiteOnly } from '@backtrack/shared';
import type {
  Evidence,
  EvidenceKind,
  Finding,
  MatchView,
  QuestionAnswer,
  ReviewResponse,
  SuggestedQuestion,
  TurningPoint,
  Verdict,
} from '@backtrack/shared';
import { useId, useState, type FormEvent, type ReactElement } from 'react';
import { askQuestion, useFetch, type Loaded } from '../../../api/index.ts';
import { clock, dateTime } from '../format.ts';
import { GameImage, initials } from '../GameImage.tsx';
import { heroPortrait } from '../images.ts';
import { sideName } from '../model/index.ts';
import { EVIDENCE_PLACES } from './evidence.ts';

export type OnJump = (evidence: Evidence, chipId: string) => void;

const VERDICT_TEXT: Record<Verdict, string> = {
  went_well: 'Went well',
  cost_you: 'Cost you',
  mixed: 'Mixed',
};

const TOPIC_TEXT: Record<Finding['topic'], string> = {
  lane: 'lane',
  items: 'items',
  build: 'build and patch',
  deaths: 'deaths',
  fights: 'fights',
  farm: 'farm',
  role: 'role in the match',
  vision: 'vision',
};

// A small shape per kind of reference, so a row of chips reads at a glance.
function ChipGlyph({ kind }: { kind: EvidenceKind }): ReactElement {
  const shape = (() => {
    switch (kind) {
      case 'lead_range':
        return <path d="M1 9 L4 5 L7 7 L11 2" />;
      case 'teamfight':
        return <circle cx="6" cy="6" r="4" />;
      case 'objective':
        return <rect x="2.5" y="2.5" width="7" height="7" />;
      case 'death':
        return <path d="M2.5 2.5 L9.5 9.5 M9.5 2.5 L2.5 9.5" />;
      case 'item_purchase':
        return <rect x="1.5" y="3" width="9" height="6" rx="1" />;
      case 'lane_result':
        return <path d="M1 4 H11 M1 8 H11" />;
      case 'position_row':
        return <path d="M2 10 V6 M6 10 V2 M10 10 V4" />;
      case 'benchmark':
        return <path d="M1 6 H11 M1 6 H7" className="chip-glyph-strong" />;
      case 'radar_axis':
        return <path d="M6 1 L10.5 3.5 V8.5 L6 11 L1.5 8.5 V3.5 Z" />;
      case 'patch_note':
        return <path d="M3 1.5 H8 L10 3.5 V10.5 H3 Z M5 5.5 H8 M5 8 H8" />;
      case 'player_series':
        return <path d="M1 10 L4 7 L7 8 L11 3 M1 10 L4 9 L7 9.5 L11 7" />;
      case 'ward':
        return <path d="M6 1.5 V10.5 M3.5 4 L6 1.5 L8.5 4" />;
      case 'income':
        return (
          <path d="M6 1.5 V10.5 M8.5 3.5 H5 A1.5 1.5 0 0 0 5 6.5 H7 A1.5 1.5 0 0 1 7 9.5 H3.5" />
        );
      case 'damage':
        return <path d="M2 10 L10 2 M7 2 H10 V5" />;
      case 'game_value':
        return <path d="M2 3 H10 M2 6 H10 M2 9 H7" />;
    }
  })();
  return (
    <svg className="chip-glyph" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      {shape}
    </svg>
  );
}

function Chips({
  evidence,
  idPrefix,
  onJump,
}: {
  evidence: readonly Evidence[];
  idPrefix: string;
  onJump: OnJump;
}): ReactElement {
  return (
    <ul className="chips" aria-label="Evidence">
      {evidence.map((item, index) => {
        const id = `${idPrefix}-${index}`;
        if (isCiteOnly(item)) {
          // Nothing on the page shows this fact, so the chip names it and does not jump.
          return (
            <li key={id}>
              <span
                className={`chip chip-cite chip-${item.kind}`}
                title="Cited from the match data; not shown on this page"
              >
                <ChipGlyph kind={item.kind} />
                <span>{item.label}</span>
                <span className="visually-hidden">, cited from {EVIDENCE_PLACES[item.kind]}</span>
              </span>
            </li>
          );
        }
        return (
          <li key={id}>
            <button
              type="button"
              id={id}
              className={`chip chip-${item.kind}`}
              aria-label={`${item.label}: show ${EVIDENCE_PLACES[item.kind]}`}
              onClick={() => onJump(item, id)}
            >
              <ChipGlyph kind={item.kind} />
              <span>{item.label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function VerdictMark({ verdict }: { verdict: Verdict }): ReactElement {
  return (
    <svg className="verdict-mark" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="7" />
      {verdict === 'went_well' ? <path d="M4.5 8 H11.5 M8 4.5 V11.5" /> : null}
      {verdict === 'cost_you' ? <path d="M4.5 8 H11.5" /> : null}
      {verdict === 'mixed' ? <path d="M8 1 A7 7 0 0 1 8 15 Z" className="verdict-half" /> : null}
    </svg>
  );
}

export function HeroPicker({
  match,
  chosen,
  onChoose,
}: {
  match: MatchView;
  chosen: number | null;
  onChoose: (slot: number) => void;
}): ReactElement {
  const labelId = useId();
  return (
    <div className="hero-picker" role="group" aria-labelledby={labelId}>
      <p id={labelId} className="hero-picker-label">
        Which hero were you?
      </p>
      {(['radiant', 'dire'] as const).map((side) => (
        <div key={side} className={`hero-row hero-row-${side}`}>
          <span className="hero-row-side">{sideName(side)}</span>
          <ul>
            {match.players
              .filter((player) => player.side === side)
              .map((player) => (
                <li key={player.playerSlot}>
                  <button
                    type="button"
                    className="hero-choice"
                    aria-pressed={chosen === player.playerSlot}
                    onClick={() => onChoose(player.playerSlot)}
                  >
                    <GameImage
                      src={heroPortrait(match.images, player.heroId)}
                      alt=""
                      width={64}
                      height={36}
                      fallback={initials(player.heroName)}
                    />
                    <span className="hero-choice-name">{player.heroName}</span>
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function timeText(point: TurningPoint): string {
  return point.time.to === null
    ? clock(point.time.from)
    : `${clock(point.time.from)} to ${clock(point.time.to)}`;
}

function TurningPoints({
  points,
  active,
  onActive,
  onShowOnChart,
  onJump,
}: {
  points: readonly TurningPoint[];
  active: number | null;
  onActive: (index: number | null, by: 'pointer' | 'focus') => void;
  onShowOnChart: (index: number) => void;
  onJump: OnJump;
}): ReactElement {
  return (
    <div className="review-turns">
      <HelpHeading
        level={3}
        title="Turning points"
        label="About the turning points"
        help="The moments that decided the game, numbered as on the lead chart above."
      />
      <ol className="turns">
        {points.map((point, index) => (
          <li
            key={index}
            id={`turning-point-${index + 1}`}
            tabIndex={-1}
            className={active === index ? 'turn turn-active' : 'turn'}
            onPointerEnter={() => onActive(index, 'pointer')}
            onPointerLeave={() => onActive(null, 'pointer')}
            onFocus={() => onActive(index, 'focus')}
            onBlur={() => onActive(null, 'focus')}
          >
            <span className={`turn-badge turn-${point.favoured ?? 'even'}`} aria-hidden="true">
              {index + 1}
            </span>
            <div className="turn-body">
              <p className="turn-meta">
                <span className="visually-hidden">Turning point {index + 1}, </span>
                {timeText(point)}
                {point.favoured === null ? null : (
                  <span className={`turn-side turn-side-${point.favoured}`}>
                    for {sideName(point.favoured)}
                  </span>
                )}
              </p>
              <h4>{point.title}</h4>
              <p>{point.text}</p>
              <Chips evidence={point.evidence} idPrefix={`chip-turn-${index}`} onJump={onJump} />
              <button type="button" className="text-button" onClick={() => onShowOnChart(index)}>
                Show on the chart
              </button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Findings({
  findings,
  onJump,
}: {
  findings: readonly Finding[];
  onJump: OnJump;
}): ReactElement {
  return (
    <ul className="findings">
      {findings.map((finding, index) => (
        <li key={index} className={`finding finding-${finding.verdict}`}>
          <p className="finding-verdict">
            <VerdictMark verdict={finding.verdict} />
            <span>{VERDICT_TEXT[finding.verdict]}</span>
            <span className="finding-topic">on {TOPIC_TEXT[finding.topic]}</span>
          </p>
          <h4>{finding.claim}</h4>
          <p>{finding.explanation}</p>
          <Chips evidence={finding.evidence} idPrefix={`chip-finding-${index}`} onJump={onJump} />
        </li>
      ))}
    </ul>
  );
}

type Asked =
  { kind: 'answer'; answer: QuestionAnswer } | { kind: 'note'; question: string; message: string };

function QuestionBox({
  matchId,
  playerSlot,
  questions,
  onJump,
}: {
  matchId: number;
  playerSlot: number;
  questions: readonly SuggestedQuestion[];
  onJump: OnJump;
}): ReactElement {
  const fetch = useFetch();
  const inputId = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState<Asked[]>([]);

  const ask = async (question: string, questionId: string | null) => {
    setBusy(true);
    try {
      const reply = await askQuestion(
        matchId,
        { playerSlot, questionId, text: question },
        { fetch },
      );
      setAsked((list) => [
        reply.status === 'answered'
          ? { kind: 'answer', answer: reply.answer }
          : {
              kind: 'note',
              question,
              message:
                reply.status === 'unsupported'
                  ? reply.message
                  : reply.status === 'limited'
                    ? `Not asked: ${reply.message}. It can be asked again from ${dateTime(reply.retryAt)}.`
                    : `The model run failed: ${reply.reason}.`,
            },
        ...list,
      ]);
    } catch {
      setAsked((list) => [
        { kind: 'note', question, message: 'The question could not be sent. Try again.' },
        ...list,
      ]);
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const question = text.trim();
    if (question === '') return;
    setText('');
    void ask(question, null);
  };

  return (
    <div className="ask">
      <h4>Ask about this game</h4>
      <ul className="ask-suggestions" aria-label="Suggested questions">
        {questions.map((question) => (
          <li key={question.id}>
            <button
              type="button"
              disabled={busy}
              onClick={() => void ask(question.text, question.id)}
            >
              {question.text}
            </button>
          </li>
        ))}
      </ul>
      <form className="ask-form" onSubmit={submit}>
        <label htmlFor={inputId} className="visually-hidden">
          Your question
        </label>
        <input
          id={inputId}
          value={text}
          maxLength={200}
          placeholder="Or type a question"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" disabled={busy || text.trim() === ''}>
          Ask
        </button>
      </form>
      {asked.length === 0 ? null : (
        <ol className="answers" aria-live="polite">
          {asked.map((item, index) =>
            item.kind === 'note' ? (
              <li key={asked.length - index} className="answer answer-note">
                <p className="answer-question">{item.question}</p>
                <p>{item.message}</p>
              </li>
            ) : (
              <li key={asked.length - index} className="answer">
                <p className="answer-question">{item.answer.question}</p>
                <p>{item.answer.answer}</p>
                <div className="lookups">
                  <p>Looked up</p>
                  <ul>
                    {item.answer.lookups.map((lookup) => (
                      <li key={`${lookup.tool}-${lookup.label}`}>{lookup.label}</li>
                    ))}
                  </ul>
                </div>
                {item.answer.evidence.length === 0 ? null : (
                  <Chips
                    evidence={item.answer.evidence}
                    idPrefix={`chip-answer-${asked.length - index}`}
                    onJump={onJump}
                  />
                )}
              </li>
            ),
          )}
        </ol>
      )}
    </div>
  );
}

export interface ReviewSectionProps {
  match: MatchView;
  // null when the job has not ended, so no review is asked for yet.
  loaded: Loaded<ReviewResponse> | null;
  chosen: number | null;
  onChoose: (slot: number) => void;
  active: number | null;
  onActive: (index: number | null, by: 'pointer' | 'focus') => void;
  onShowOnChart: (index: number) => void;
  onJump: OnJump;
  // Asks for the review again after a failure.
  onRetry: () => void;
}

function Body(props: ReviewSectionProps): ReactElement {
  const { match, loaded, chosen, onJump } = props;
  if (loaded === null) {
    return (
      <p className="review-note">
        The review appears once the match is read and its metrics are computed.
      </p>
    );
  }
  const running = (
    <p className="loading review-running" role="status">
      Writing the review. When a model writes it, this takes up to a minute.
    </p>
  );
  if (loaded.status === 'idle' || loaded.status === 'loading') return running;
  if (loaded.status === 'error') {
    return (
      <div className="review-problem">
        <p className="load-problem">The review could not be loaded.</p>
        <button type="button" className="text-button" onClick={props.onRetry}>
          Try again
        </button>
      </div>
    );
  }
  const response = loaded.data;
  if (response.status === 'ready' && !Array.isArray(response.review?.turningPoints)) {
    return <p className="load-problem">The review could not be read.</p>;
  }
  if (response.status === 'unavailable') {
    return <p className="review-missing">No review for this match: {response.reason}.</p>;
  }
  if (response.status === 'limited') {
    return (
      <p className="review-missing">
        The review is not written now: {response.message}. It can be written from{' '}
        {dateTime(response.retryAt)}.
      </p>
    );
  }
  if (response.status === 'running') return running;
  if (response.status === 'failed') {
    return (
      <div className="review-problem">
        <p className="review-missing">The model could not write this review: {response.reason}.</p>
        <button type="button" className="text-button" onClick={props.onRetry}>
          Try again
        </button>
      </div>
    );
  }
  const { review, check, lookups, incomplete } = response;
  const player = match.players.find((p) => p.playerSlot === review.subject.playerSlot);
  const left = check.dropped.turningPoints + check.dropped.findings;
  return (
    <>
      <div className="review-grid">
        <TurningPoints
          points={review.turningPoints}
          active={props.active}
          onActive={props.onActive}
          onShowOnChart={props.onShowOnChart}
          onJump={onJump}
        />
        <div className="review-player">
          {chosen === null || player === undefined ? (
            <div className="review-invite">
              <h3>Your game</h3>
              <p>
                Pick the hero you played above. The review then looks at your lane, your first major
                item, your deaths, your build against the patch notes, and how you compare with the
                other nine players.
              </p>
            </div>
          ) : (
            <>
              <h3>Your game as {player.heroName}</h3>
              <Findings findings={review.findings} onJump={onJump} />
              <div className="unknowns">
                <h4>Where the data stops</h4>
                <ul>
                  {review.unknowns.map((unknown) => (
                    <li key={unknown}>{unknown}</li>
                  ))}
                </ul>
              </div>
              <QuestionBox
                key={player.playerSlot}
                matchId={match.matchId}
                playerSlot={player.playerSlot}
                questions={review.suggestedQuestions}
                onJump={onJump}
              />
            </>
          )}
        </div>
      </div>
      {incomplete ? (
        <p className="review-note">
          This review is incomplete: the model reached its lookup limit before it finished.
        </p>
      ) : null}
      {lookups.length === 0 ? null : (
        <div className="lookups review-lookups">
          <p>Looked up for this review</p>
          <ul>
            {lookups.map((lookup) => (
              <li key={`${lookup.tool}-${lookup.label}`}>{lookup.label}</li>
            ))}
          </ul>
        </div>
      )}
      {left === 0 ? null : (
        <p className="review-note">
          Left out: {left} {left === 1 ? 'part' : 'parts'} of the review whose evidence did not
          match this match&apos;s data.
        </p>
      )}
    </>
  );
}

export function ReviewSection(props: ReviewSectionProps): ReactElement {
  const data = props.loaded?.status === 'ok' ? props.loaded.data : null;
  const ready = data?.status === 'ready';
  const author = data?.status === 'ready' ? data.author : null;
  return (
    <section className="section review" id="review" aria-labelledby="review-heading">
      <div className="review-head">
        <h2 id="review-heading">Review</h2>
        {author === null ? null : author.kind === 'sample' ? (
          <p className="sample-label">
            Sample text: written by fixed templates from this match&apos;s data, not by AI yet.
          </p>
        ) : (
          <p className="sample-label model-label">
            Written by the model {author.model} from this match&apos;s data and patch notes. It can
            be wrong: each claim links to what it cites.
          </p>
        )}
      </div>
      {ready ? (
        <HeroPicker match={props.match} chosen={props.chosen} onChoose={props.onChoose} />
      ) : null}
      <Body {...props} />
    </section>
  );
}
