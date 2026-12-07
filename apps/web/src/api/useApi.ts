import { useEffect, useRef, useState } from 'react';
import type { CallOptions } from './client.ts';
import { useFetch } from './fetch-context.tsx';

export type Loaded<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; data: T }
  | { status: 'error'; error: unknown };

// Loads once for each key, and again when the key changes. A null key loads nothing.
export function useApi<T>(
  key: string | null,
  load: (options: CallOptions) => Promise<T>,
): Loaded<T> {
  const fetch = useFetch();
  const loadRef = useRef(load);
  const [held, setHeld] = useState<{ key: string; loaded: Loaded<T> } | null>(null);

  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    loadRef.current({ fetch, signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setHeld({ key, loaded: { status: 'ok', data } });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setHeld({ key, loaded: { status: 'error', error } });
      },
    );
    return () => controller.abort();
  }, [key, fetch]);

  if (key === null) return { status: 'idle' };
  return held?.key === key ? held.loaded : { status: 'loading' };
}
