/**
 * Stockage des demandes de souscription dans Realtime Database.
 *
 * Schéma :
 *   chiro/users/{uid}/souscriptions/{pushKey}/
 *     programId, programTitre, duree (jours), slotsPercent, phone, paymentMethod ('bank' | 'mobile'),
 *     paid (false par défaut, basculé manuellement à true par l'admin
 *           une fois le virement / mobile money reçu),
 *     date (ISO string),
 *     paidAt (ISO string, défini par l'admin à l'activation),
 *     status ('pending' | 'paid' | 'expired')
 *
 * On écrit côté client UNIQUEMENT pour `paid = false`. La validation (`paid = true`)
 * sera faite par l'admin (ou plus tard une cloud function).
 */
import { push, ref, set } from 'firebase/database';

import { rtdb } from '../config/firebase';

export type PaymentMethod = 'bank' | 'mobile';

export type SubscriptionRecord = {
  programId: string;
  programTitre: string;
  duree: number;
  slotsPercent: Record<string, number>;
  phone: string;
  paymentMethod: PaymentMethod;
  paid: boolean;
  date: string;
  status: 'pending' | 'paid' | 'expired';
  paidAt?: string;
  expiredAt?: string;
};

export async function createSubscriptionRequest(params: {
  uid: string;
  programId: string;
  programTitre: string;
  phone: string;
  paymentMethod: PaymentMethod;
}): Promise<string> {
  const { uid, programId, programTitre, phone, paymentMethod } = params;
  const listRef = ref(rtdb, `chiro/users/${uid}/souscriptions`);
  const newRef = push(listRef);
  const record: SubscriptionRecord = {
    programId,
    programTitre,
    duree: 7,
    slotsPercent: {},
    phone: phone.trim(),
    paymentMethod,
    paid: false,
    date: new Date().toISOString(),
    status: 'pending',
  };
  await set(newRef, record);
  return newRef.key ?? '';
}
