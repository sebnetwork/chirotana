import { useEffect, useMemo, useState } from 'react';
import { onValue, ref } from 'firebase/database';
import { getUniqueId } from 'react-native-device-info';

import { rtdb } from '../config/firebase';
import { findUserKeyByUid } from './userProgress';

const INVALID_IDS = new Set(['', 'unknown']);

/**
 * Détecte si `chiro/users/{userKey}/signature` (RTDB) diffère de l’ID installation courant.
 * Tant qu’aucune signature n’est enregistrée, pas d’écart (pas de modal).
 */
export function useDeviceSignatureMismatch(
  uid: string | null,
  authReady: boolean,
): {
  mismatch: boolean;
  shouldShowModal: boolean;
  acknowledge: () => void;
} {
  const [localId, setLocalId] = useState<string | null>(null);
  /** `undefined` = chargement, `null` = pas de champ signature */
  const [storedSignature, setStoredSignature] = useState<string | null | undefined>(undefined);
  const [userKey, setUserKey] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setDismissed(false);
  }, [uid]);

  useEffect(() => {
    if (!uid || !authReady) {
      setLocalId(null);
      setUserKey(null);
      setStoredSignature(undefined);
      return;
    }
    setUserKey(null);
    setStoredSignature(undefined);
    let cancelled = false;
    getUniqueId()
      .then((id) => {
        const t = id.trim();
        if (INVALID_IDS.has(t.toLowerCase())) {
          if (!cancelled) setLocalId(null);
          return;
        }
        if (!cancelled) setLocalId(t);
      })
      .catch(() => {
        if (!cancelled) setLocalId(null);
      });

    findUserKeyByUid(uid).then((key) => {
      if (cancelled) return;
      setUserKey(key);
    });

    return () => {
      cancelled = true;
    };
  }, [uid, authReady]);

  useEffect(() => {
    if (!userKey) {
      if (!uid) setStoredSignature(undefined);
      return;
    }
    const sigRef = ref(rtdb, `chiro/users/${userKey}/signature`);
    return onValue(sigRef, (snap) => {
      const v = snap.val();
      if (typeof v === 'string' && v.length > 0) {
        setStoredSignature(v);
      } else {
        setStoredSignature(null);
      }
    });
  }, [userKey, uid]);

  const mismatch = useMemo(() => {
    if (!uid || !localId) return false;
    if (storedSignature === undefined) return false;
    if (storedSignature === null) return false;
    return storedSignature !== localId;
  }, [uid, localId, storedSignature]);

  const shouldShowModal = Boolean(uid && authReady && mismatch && !dismissed);

  return {
    mismatch,
    shouldShowModal,
    acknowledge: () => setDismissed(true),
  };
}
