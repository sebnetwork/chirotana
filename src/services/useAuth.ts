import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';

import { auth } from '../config/firebase';

export type AuthState = {
  user: User | null;
  /** `true` tant que `onAuthStateChanged` n'a pas encore émis sa première valeur. */
  initializing: boolean;
};

/** Hook : suit la session Firebase Auth en temps réel. */
export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>({
    user: auth.currentUser,
    initializing: !auth.currentUser,
  });

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setState({ user: u, initializing: false });
    });
    return unsub;
  }, []);

  return state;
}
