import { useEffect, useState } from 'react';

import {
  findUserKeyByUid,
  subscribeToUserPrograms,
  type PendingSubscriptionByProgram,
  type SlotsPercentByProgram,
  type SubscriptionsByProgram,
} from './userProgress';

type State = {
  userKey: string | null;
  slotsPercentByProgram: SlotsPercentByProgram;
  subscriptionsByProgram: SubscriptionsByProgram;
  pendingSubscriptionByProgram: PendingSubscriptionByProgram;
  loading: boolean;
};

const EMPTY_STATE: State = {
  userKey: null,
  slotsPercentByProgram: {},
  subscriptionsByProgram: {},
  pendingSubscriptionByProgram: {},
  loading: false,
};

/**
 * Hook : récupère la clé Firebase du user puis écoute sa progression
 * + ses souscriptions par programme en temps réel. `uid = null` (utilisateur
 * non connecté) renvoie immédiatement un état vide.
 */
export function useUserProgress(uid: string | null): State {
  const [state, setState] = useState<State>(() =>
    uid ? { ...EMPTY_STATE, loading: true } : EMPTY_STATE,
  );

  useEffect(() => {
    if (!uid) {
      setState(EMPTY_STATE);
      return;
    }
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    setState({ ...EMPTY_STATE, loading: true });

    findUserKeyByUid(uid)
      .then((key) => {
        if (cancelled) return;
        if (!key) {
          setState({ ...EMPTY_STATE, loading: false });
          return;
        }
        unsubscribe = subscribeToUserPrograms(key, (data) => {
          if (cancelled) return;
          setState({
            userKey: key,
            slotsPercentByProgram: data.slotsPercentByProgram,
            subscriptionsByProgram: data.subscriptionsByProgram,
            pendingSubscriptionByProgram: data.pendingSubscriptionByProgram,
            loading: false,
          });
        });
      })
      .catch(() => {
        if (cancelled) return;
        setState((s) => ({ ...s, loading: false }));
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [uid]);

  return state;
}
