import { useEffect, useState } from 'react';

import { subscribeToPrograms, type Program } from './programs';

type State = {
  programs: Program[];
  loading: boolean;
  error: Error | null;
};

/** Hook : programmes + état de chargement, mis à jour en temps réel. */
export function usePrograms(): State {
  const [state, setState] = useState<State>({
    programs: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    const unsubscribe = subscribeToPrograms(
      (programs) => setState({ programs, loading: false, error: null }),
      (error) => setState((s) => ({ ...s, loading: false, error })),
    );
    return () => unsubscribe();
  }, []);

  return state;
}
