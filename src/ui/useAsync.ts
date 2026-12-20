import { useCallback, useEffect, useRef, useState } from 'react';

export interface AsyncState<T> {
  data: T | null;
  error: string;
  loading: boolean;
  reload(): void;
  set(data: T): void;
}

/** Run `load` now and whenever `deps` change; an answer to an older ask is dropped. */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  // A new ask when a dep changes (state adjusted during render, as React recommends for props) or
  // on reload.
  const [request, setRequest] = useState(() => ({ deps }));
  if (request.deps.length !== deps.length || request.deps.some((dep, i) => !Object.is(dep, deps[i]))) setRequest({ deps });
  const [result, setResult] = useState<{ request: object | null; data: T | null; error: string }>({ request: null, data: null, error: '' });
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });

  useEffect(() => {
    let live = true;
    loader.current().then(
      (data) => live && setResult({ request, data, error: '' }),
      (error: unknown) => live && setResult((r) => ({ request, data: r.data, error: error instanceof Error ? error.message : String(error) })),
    );
    return () => {
      live = false;
    };
  }, [request]);

  const reload = useCallback(() => setRequest((r) => ({ deps: r.deps })), []);
  const set = useCallback((data: T) => setResult({ request, data, error: '' }), [request]);
  const current = result.request === request;
  return { data: result.data, error: current ? result.error : '', loading: !current, reload, set };
}
