/**
 * Pied de page contact (accueil app).
 *
 * RTDB : `chiro/footer`
 *   { email, phone, addressLines: string[] }
 */
import { get, ref } from 'firebase/database';

import { rtdb } from '../config/firebase';

const FOOTER_PATH = 'chiro/footer';

export type HomeFooterContact = {
  email: string;
  phone: string;
  addressLines: string[];
};

export const DEFAULT_HOME_FOOTER: HomeFooterContact = {
  email: 'secretariat@chirotana.com',
  phone: '+261 38 73 810 16',
  addressLines: ['10 rue Rainizanabololona, ANTANIMENA', 'Galerie Plaza, AMBATOBE'],
};

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function normalizeAddressLines(raw: unknown): string[] {
  if (!raw) return [...DEFAULT_HOME_FOOTER.addressLines];
  const entries = Array.isArray(raw)
    ? raw
    : typeof raw === 'object'
      ? Object.values(raw as Record<string, unknown>)
      : [];
  const lines = entries
    .map((x) => String(x ?? '').trim())
    .filter((s) => s.length > 0);
  return lines.length > 0 ? lines : [...DEFAULT_HOME_FOOTER.addressLines];
}

export function mergeHomeFooter(raw: Record<string, unknown> | null): HomeFooterContact {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_HOME_FOOTER };
  return {
    email: asString(raw.email).trim() || DEFAULT_HOME_FOOTER.email,
    phone: asString(raw.phone).trim() || DEFAULT_HOME_FOOTER.phone,
    addressLines: normalizeAddressLines(raw.addressLines),
  };
}

export async function fetchHomeFooter(): Promise<HomeFooterContact> {
  const snap = await get(ref(rtdb, FOOTER_PATH));
  const val = snap.val() as Record<string, unknown> | null;
  return mergeHomeFooter(val);
}
