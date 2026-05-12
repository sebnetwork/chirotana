import { useEffect, useState } from 'react';

import { fetchHomeCategories, type HomeCategory } from './homeCategories';

type State = {
  categories: HomeCategory[];
  loading: boolean;
  error: Error | null;
};

/** Charge `chiro/homeCategories` une fois (one-shot) à l'ouverture de l'app. */
export function useHomeCategories(): State {
  const [state, setState] = useState<State>({
    categories: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    fetchHomeCategories()
      .then((categories) => {
        if (cancelled) return;
        setState({ categories, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          categories: [],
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
