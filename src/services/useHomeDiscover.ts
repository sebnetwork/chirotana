import { useEffect, useState } from 'react';

import { fetchHomeDiscover, mergeHomeDiscover, type HomeDiscoverConfig } from './homeDiscover';

type State = {
  discover: HomeDiscoverConfig;
  loading: boolean;
  error: Error | null;
};

/** Charge `chiro/discover` une fois au démarrage. */
export function useHomeDiscover(): State {
  const [state, setState] = useState<State>({
    discover: mergeHomeDiscover(null),
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    fetchHomeDiscover()
      .then((discover) => {
        if (cancelled) return;
        setState({ discover, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          discover: mergeHomeDiscover(null),
          loading: false,
          error: err instanceof Error ? err : new Error(String(err)),
        });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
