import { useEffect, useMemo, useState } from 'react';
import { onValue, ref } from 'firebase/database';

import { rtdb } from '../config/firebase';

export function digitsOnlyPhone(raw: string): string {
  return raw.replace(/\D/g, '');
}

/** URL `wa.me` pour ouvrir WhatsApp (numéro avec indicatif, sans +). */
export function buildWhatsappMeUrl(phoneRaw: string): string | null {
  const digits = digitsOnlyPhone(phoneRaw);
  if (digits.length < 8) return null;
  return `https://wa.me/${digits}`;
}

/**
 * Numéro affiché / marketing sous `chiro/whatsapp` (ex. "+261342734852").
 */
export function useChiroWhatsapp(): { phone: string; waUrl: string | null } {
  const [phone, setPhone] = useState('');

  useEffect(() => {
    const r = ref(rtdb, 'chiro/whatsapp');
    return onValue(r, (snap) => {
      const v = snap.val();
      setPhone(typeof v === 'string' ? v.trim() : '');
    });
  }, []);

  const waUrl = useMemo(() => (phone ? buildWhatsappMeUrl(phone) : null), [phone]);

  return { phone, waUrl };
}
