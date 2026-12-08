import type { FormEvent, ReactElement } from 'react';
import { Help } from '../../components/index.ts';

export interface LookupFormProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  error: string | null;
  busy: boolean;
  compact?: boolean;
}

export function LookupForm({
  value,
  onChange,
  onSubmit,
  error,
  busy,
  compact = false,
}: LookupFormProps): ReactElement {
  const id = compact ? 'match-id-compact' : 'match-id';
  const errorId = `${id}-error`;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form
      className={compact ? 'lookup lookup-compact' : 'lookup'}
      onSubmit={submit}
      noValidate
      role="search"
    >
      {compact ? (
        <label htmlFor={id} className="visually-hidden">
          Match id
        </label>
      ) : (
        <div className="help-row lookup-head">
          <label htmlFor={id} className="lookup-label">
            Match id
          </label>
          <Help label="About looking up a match">
            A match OpenDota has not parsed yet takes a few minutes before the full review is ready.
          </Help>
        </div>
      )}
      <div className="lookup-row">
        <input
          id={id}
          name="match"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          placeholder={compact ? 'Match id' : undefined}
          value={value}
          aria-invalid={error === null ? undefined : true}
          aria-describedby={error === null ? undefined : errorId}
          onChange={(event) => onChange(event.target.value)}
        />
        <button type="submit" disabled={busy}>
          Look up
        </button>
      </div>
      {error === null ? null : (
        <p id={errorId} className="lookup-error">
          {error}
        </p>
      )}
    </form>
  );
}
