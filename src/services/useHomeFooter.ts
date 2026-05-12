import { useEffect, useState } from 'react';

import { DEFAULT_HOME_FOOTER, fetchHomeFooter, type HomeFooterContact } from './homeFooter';

type State = {
  footer: HomeFooterContact;
  loading: boolean;
  error: Error | null;
};

/** Charge `chiro/footer` une fois au démarrage (comme les cartes d'accueil). */
export function useHomeFooter(): State {
  const [state, setState] = useState<State>({
    footer: { ...DEFAULT_HOME_FOOTER },
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    fetchHomeFooter()
      .then((footer) => {
        if (cancelled) return;
        setState({ footer, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          footer: { ...DEFAULT_HOME_FOOTER },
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
