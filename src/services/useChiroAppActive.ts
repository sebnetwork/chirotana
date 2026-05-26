import { useEffect, useState } from 'react';
import { onValue, ref } from 'firebase/database';

import { rtdb } from '../config/firebase';

/**
 * `chiro/app_active` : uniquement la valeur booléenne `false` met l'app en maintenance.
 * Absence de nœud, `true` ou autre type → application considérée comme active.
 */
export function parseChiroAppActive(value: unknown): boolean {
  return value !== false;
}

export function useChiroAppActive(): { appActive: boolean; rtdbReady: boolean } {
  const [appActive, setAppActive] = useState(true);
  const [rtdbReady, setRtdbReady] = useState(false);

  useEffect(() => {
    const r = ref(rtdb, 'chiro/app_active');
    return onValue(r, (snap) => {
      setAppActive(parseChiroAppActive(snap.val()));
      setRtdbReady(true);
    });
  }, []);

  return { appActive, rtdbReady };
}
