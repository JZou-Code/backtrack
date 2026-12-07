import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router';
import { LookupForm, type LookupFormProps } from '../LookupForm.tsx';

export const EXAMPLES = [
  { matchId: 8855104859, note: 'Ranked all pick, 44:26, Radiant won' },
  { matchId: 9124853730, note: 'Captains mode, 35:39, Radiant won' },
  { matchId: 9124792639, note: 'Captains mode, 42:04, Dire won' },
] as const;

const PARTS = [
  {
    title: 'How the game went',
    text: 'The net worth or experience lead minute by minute, with every teamfight, tower, Roshan kill and first blood on the same time line.',
  },
  { title: 'Scoreboard', text: 'Both teams with kills, net worth, farm and final items.' },
  {
    title: 'Lanes at 10:00',
    text: 'Each lane with its players paired by net worth, and who was ahead in gold, experience and last hits.',
  },
  {
    title: 'One player',
    text: 'Item and death times, farm against the lane opponent, and how the game compares with other games on the hero.',
  },
] as const;

export function Landing({ form }: { form: LookupFormProps }): ReactElement {
  return (
    <section className="landing" aria-labelledby="landing-heading">
      <div className="landing-main">
        <h1 id="landing-heading">Read a Dota 2 match in a minute</h1>
        <p className="landing-lead">
          Enter a match id to see how the lead moved, how each lane went at 10 minutes, and one
          player&apos;s game in detail.
        </p>
        <LookupForm {...form} />
        <div className="examples">
          <h2>Or open a match</h2>
          <ul>
            {EXAMPLES.map((example) => (
              <li key={example.matchId}>
                <Link to={`/?match=${example.matchId}`}>{example.matchId}</Link>
                <span>{example.note}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="landing-foot">
          A match OpenDota has not parsed yet takes a few minutes before the full review is ready.
        </p>
      </div>
      <div className="landing-parts">
        <h2>What the review shows, top to bottom</h2>
        <ol>
          {PARTS.map((part) => (
            <li key={part.title}>
              <h3>{part.title}</h3>
              <p>{part.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export type StatusTone = 'working' | 'problem';

export interface StatusBlockProps {
  tone: StatusTone;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

// A whole-page state: what is happening or what went wrong, and what to do next.
export function StatusBlock({ tone, title, children, action }: StatusBlockProps): ReactElement {
  return (
    <section className={`status-block status-${tone}`} aria-labelledby="status-heading">
      {tone === 'working' ? <span className="progress" aria-hidden="true" /> : null}
      <h1 id="status-heading">{title}</h1>
      {children}
      {action === undefined ? null : <div className="status-action">{action}</div>}
    </section>
  );
}

// Stands in for the sections that need parsed data.
export function Notice({
  title,
  children,
  working = false,
}: {
  title: string;
  children: ReactNode;
  working?: boolean;
}): ReactElement {
  return (
    <section
      className={working ? 'notice notice-working' : 'notice'}
      aria-labelledby="notice-heading"
    >
      {working ? <span className="progress" aria-hidden="true" /> : null}
      <h2 id="notice-heading">{title}</h2>
      {children}
    </section>
  );
}

// A link named a match nobody has looked up: the visitor decides whether to fetch it.
export function FormState({
  matchId,
  form,
}: {
  matchId: number;
  form: LookupFormProps;
}): ReactElement {
  return (
    <section className="landing landing-single" aria-labelledby="form-state-heading">
      <div className="landing-main">
        <h1 id="form-state-heading">Match {matchId} is not here yet</h1>
        <p className="landing-lead">
          Nobody has looked up this match. Look it up to fetch it from OpenDota; a match OpenDota
          has not parsed yet takes a few minutes before the full review is ready.
        </p>
        <LookupForm {...form} />
      </div>
    </section>
  );
}

function waitText(seconds: number | null): string {
  if (seconds === null) return 'later';
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes === 1 ? 'in about a minute' : `in about ${minutes} minutes`;
}

export function LimitedState({
  message,
  retryAfterSeconds,
}: {
  message: string;
  retryAfterSeconds: number | null;
}): ReactElement {
  return (
    <StatusBlock tone="problem" title="Too many new lookups from this address">
      <p>{`${message.charAt(0).toUpperCase()}${message.slice(1)}`}</p>
      <p>You can look up a new match again {waitText(retryAfterSeconds)}.</p>
      <div className="examples">
        <h2>These matches are already looked up</h2>
        <ul>
          {EXAMPLES.map((example) => (
            <li key={example.matchId}>
              <Link to={`/?match=${example.matchId}`}>{example.matchId}</Link>
              <span>{example.note}</span>
            </li>
          ))}
        </ul>
      </div>
    </StatusBlock>
  );
}
