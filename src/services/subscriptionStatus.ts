/**
 * Statuts et règles d'expiration des souscriptions (`chiro/users/.../souscriptions`).
 */

export type SubscriptionStatus = 'pending' | 'paid' | 'expired';

const MS_PER_DAY = 86400000;

function startOfLocalDayMs(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * true si `paidAt` + `duree` jours calendaires (locaux) est dépassé.
 * Aligné sur la Cloud Function (jours civils ; fin du jour N inclus).
 */
export function isPaidSubscriptionExpired(
  paidAt: string | undefined,
  duree: number | undefined,
  now: Date = new Date(),
): boolean {
  if (!paidAt?.trim()) return false;
  const paid = new Date(paidAt);
  if (Number.isNaN(paid.getTime())) return false;
  const days = Number(duree);
  if (!Number.isFinite(days) || days <= 0) return false;

  const paidDayStart = startOfLocalDayMs(paid);
  const todayStart = startOfLocalDayMs(now);
  const expiryDayStart = paidDayStart + days * MS_PER_DAY;
  return todayStart >= expiryDayStart;
}

export function resolveSubscriptionStatus(sub: {
  status?: string;
  paid?: boolean;
  paidAt?: string;
  duree?: number;
} | null | undefined): SubscriptionStatus {
  if (!sub || typeof sub !== 'object') return 'pending';
  const raw = String(sub.status ?? '').toLowerCase();
  if (raw === 'expired') return 'expired';
  if (raw === 'paid' || sub.paid === true) {
    if (isPaidSubscriptionExpired(sub.paidAt, sub.duree)) return 'expired';
    return 'paid';
  }
  return 'pending';
}

export function isSubscriptionActive(sub: {
  status?: string;
  paid?: boolean;
  paidAt?: string;
  duree?: number;
} | null | undefined): boolean {
  return resolveSubscriptionStatus(sub) === 'paid';
}
