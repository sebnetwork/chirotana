/**
 * Textes affichés dans le modal « Finaliser ma souscription » (coordonnées paiement).
 *
 * RTDB : `chiro/checkoutPayment`
 *
 * Les libellés des boutons « Virement bancaire » / « Mobile money » et le nombre
 * de moyens de paiement restent fixes dans l’app.
 *
 * Placeholder optionnel dans `mobileInstruction` : `{{priceLine}}` est remplacé par
 * `priceValue` + espace + `priceHint` du programme (modal package).
 */
import { get, ref } from 'firebase/database';

import { rtdb } from '../config/firebase';

const PATH = 'chiro/checkoutPayment';

export type HomeCheckoutPaymentCopy = {
  bankName: string;
  bankHolder: string;
  bankIban: string;
  bankBic: string;
  bankReferenceLine: string;
  mobileNumber: string;
  mobileInstruction: string;
  disclaimer: string;
};

export const DEFAULT_HOME_CHECKOUT_PAYMENT: HomeCheckoutPaymentCopy = {
  bankName: 'BMOI — Banque Malgache de l’Océan Indien',
  bankHolder: 'Chirotana SARL',
  bankIban: 'MG00 0050 0001 2345 6789 0001 21',
  bankBic: 'BMOIMGMG',
  bankReferenceLine: 'Indiquer "CHIRO + numéro de téléphone" en référence',
  mobileNumber: '03427 348 52',
  mobileInstruction:
    'Envoie {{priceLine}} à ce numéro et indique ton numéro de téléphone en référence du paiement.',
  disclaimer:
    'La validation peut prendre jusqu’à 1 h après la réception du paiement, uniquement pendant les heures ouvrables. En dehors de ces créneaux (soirs, week-ends et jours fériés), le traitement reprend à la prochaine reprise d’activité et le délai peut être plus long.',
};

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function mergeHomeCheckoutPayment(raw: Record<string, unknown> | null): HomeCheckoutPaymentCopy {
  const d = DEFAULT_HOME_CHECKOUT_PAYMENT;
  if (!raw || typeof raw !== 'object') {
    return { ...d };
  }
  return {
    bankName: asString(raw.bankName).trim() || d.bankName,
    bankHolder: asString(raw.bankHolder).trim() || d.bankHolder,
    bankIban: asString(raw.bankIban).trim() || d.bankIban,
    bankBic: asString(raw.bankBic).trim() || d.bankBic,
    bankReferenceLine: asString(raw.bankReferenceLine).trim() || d.bankReferenceLine,
    mobileNumber: asString(raw.mobileNumber).trim() || d.mobileNumber,
    mobileInstruction: asString(raw.mobileInstruction).trim() || d.mobileInstruction,
    disclaimer: asString(raw.disclaimer).trim() || d.disclaimer,
  };
}

export async function fetchHomeCheckoutPayment(): Promise<HomeCheckoutPaymentCopy> {
  const snap = await get(ref(rtdb, PATH));
  return mergeHomeCheckoutPayment(snap.val() as Record<string, unknown> | null);
}

/** Remplace `{{priceLine}}` dans la consigne mobile money (prix depuis le programme). */
export function formatMobileInstruction(template: string, priceLine: string): string {
  const line = priceLine.trim() || 'le montant affiché pour ce programme';
  return template.split('{{priceLine}}').join(line);
}
