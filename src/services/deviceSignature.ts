/**
 * Identifiant d’installation (react-native-device-info) stocké sur le noeud RTDB
 * `chiro/users/{uid}.signature` pour lier le compte à l’appareil.
 */
import { get, ref, update } from 'firebase/database';
import { getUniqueId } from 'react-native-device-info';

import { auth, rtdb } from '../config/firebase';
import { ensureUserRtdbNode } from './auth';

const INVALID_IDS = new Set(['', 'unknown']);

/**
 * Lit l’ID appareil / installation, compare à `signature` sur le user RTDB.
 * Si déjà identique : no-op. Sinon : fusionne `signature` sur `chiro/users/{uid}`.
 * Garantit que le noeud user existe avant mise à jour.
 */
export async function syncUserDeviceSignature(uid: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) {
    throw new Error('Session invalide.');
  }

  await ensureUserRtdbNode(user);

  const raw = (await getUniqueId()).trim();
  if (INVALID_IDS.has(raw.toLowerCase())) {
    throw new Error(
      "Impossible de lire l'identifiant de cet appareil. Réessaie ou redémarre l'application.",
    );
  }

  const userRef = ref(rtdb, `chiro/users/${uid}`);
  const snap = await get(userRef);
  const existing = snap.val() as { signature?: string } | null;
  if (typeof existing?.signature === 'string' && existing.signature === raw) {
    return;
  }

  await update(userRef, { signature: raw });
}
