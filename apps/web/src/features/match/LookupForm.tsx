import type { FormEvent, ReactElement } from 'react';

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
      <label htmlFor={id} className={compact ? 'visually-hidden' : 'lookup-label'}>
        Match id
      </label>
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
