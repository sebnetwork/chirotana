/**
 * Expiration des souscriptions payées après `duree` jours calendaires depuis `paidAt`.
 * Utilisé par la Cloud Function planifiée et testable en isolation.
 */

/** Fuseau aligné sur le cron (minuit local). */
const SUBSCRIPTION_TIMEZONE = 'Indian/Antananarivo';

/**
 * Début de journée civile (00:00) dans le fuseau donné, en timestamp UTC ms.
 */
function startOfDayMs(date, timeZone = SUBSCRIPTION_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const d = Number(parts.find((p) => p.type === 'day')?.value);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return NaN;
  }
  const utcGuess = Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  const offsetMs = getTimeZoneOffsetMs(new Date(utcGuess), timeZone);
  return utcGuess - offsetMs;
}

/** Décalage fuseau (ms) : heure locale affichée − UTC. */
function getTimeZoneOffsetMs(date, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = dtf.formatToParts(date);
  const map = Object.fromEntries(parts.filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  );
  return asUtc - date.getTime();
}

/**
 * true si la souscription payée a dépassé sa durée (jour de fin inclus).
 * Ex. paidAt = 8 mai, duree = 7 → expire à partir du 15 mai 00:00 (fuseau Antananarivo).
 */
function isPaidSubscriptionExpired(paidAt, duree, now = new Date()) {
  if (!paidAt || typeof paidAt !== 'string') return false;
  const paid = new Date(paidAt);
  if (Number.isNaN(paid.getTime())) return false;
  const days = Number(duree);
  if (!Number.isFinite(days) || days <= 0) return false;

  const paidDayStart = startOfDayMs(paid);
  const todayStart = startOfDayMs(now);
  if (!Number.isFinite(paidDayStart) || !Number.isFinite(todayStart)) return false;

  const expiryDayStart = paidDayStart + days * 86400000;
  return todayStart >= expiryDayStart;
}

/**
 * Parcourt `chiro/users` et retourne les mises à jour RTDB à appliquer.
 */
function collectExpiryUpdates(usersTree, now = new Date()) {
  const updates = {};
  let expiredCount = 0;

  for (const [userKey, user] of Object.entries(usersTree || {})) {
    if (!user || typeof user !== 'object') continue;
    const subs = user.souscriptions;
    if (!subs || typeof subs !== 'object') continue;

    for (const [subId, sub] of Object.entries(subs)) {
      if (!sub || typeof sub !== 'object') continue;
      const status = String(sub.status ?? '').toLowerCase();
      if (status === 'expired') continue;
      const paidActive =
        status === 'paid' || (sub.paid === true && status !== 'pending');
      if (!paidActive) continue;

      if (!isPaidSubscriptionExpired(sub.paidAt, sub.duree, now)) continue;

      const base = `chiro/users/${userKey}/souscriptions/${subId}`;
      updates[`${base}/status`] = 'expired';
      updates[`${base}/paid`] = false;
      updates[`${base}/expiredAt`] = now.toISOString();
      expiredCount += 1;
    }
  }

  return { updates, expiredCount };
}

module.exports = {
  SUBSCRIPTION_TIMEZONE,
  isPaidSubscriptionExpired,
  collectExpiryUpdates,
};
