import type { ReactElement } from 'react';
import { ApiUnreachableError, isNotFound, type Loaded } from '../../api/index.ts';

// What to show while something loads, or when it could not be loaded.
export function LoadProblem({
  loaded,
  what,
}: {
  loaded: Loaded<unknown>;
  what: string;
}): ReactElement | null {
  if (loaded.status === 'ok' || loaded.status === 'idle') return null;
  if (loaded.status === 'loading') {
    return (
      <p className="loading" role="status">
        Loading {what}.
      </p>
    );
  }
  const { error } = loaded;
  const message =
    error instanceof ApiUnreachableError
      ? 'The API is not answering. Start it with npm run dev, then reload the page.'
      : isNotFound(error) && error instanceof Error
        ? `${error.message.charAt(0).toUpperCase()}${error.message.slice(1)}.`
        : `The API failed: ${error instanceof Error ? error.message : String(error)}`;
  return (
    <p className="load-problem" role="alert">
      {message}
    </p>
  );
}
