/**
 * Cloud Functions — proxy Cloudflare Stream pour l'admin Chirotana.
 *
 *  - getCloudflareDirectUploadUrl : génère une URL d'upload one-shot Cloudflare
 *    (le navigateur upload ensuite directement, sans passer par Functions).
 *  - getCloudflareVideoStatus : poll le statut d'une vidéo (preview / playback / readyToStream).
 *  - deleteCloudflareVideo : supprime une vidéo Cloudflare par son `uid` (idempotent).
 *  - updateCloudflareThumbnailTimestamp : règle `thumbnailTimestampPct` sur une vidéo
 *    (0 = 1ère frame, 0.5 = milieu, 1 = dernière frame).
 *  - expireSubscriptionsDaily : chaque nuit à minuit (Antananarivo), passe en `expired`
 *    les souscriptions `paid` dont paidAt + duree jours est dépassé.
 *
 * ⚠️ V1 sans Firebase Auth — toute personne ayant l'URL de l'admin peut appeler
 * ces endpoints et donc déclencher des uploads sur ton compte Cloudflare.
 * À durcir avant production : activer Firebase Auth + vérifier `request.auth`
 * + restreindre par allowlist d'emails (TODO_AUTH).
 *
 * Secrets attendus :
 *   firebase functions:secrets:set CLOUDFLARE_ACCOUNT_ID
 *   firebase functions:secrets:set CLOUDFLARE_API_TOKEN
 */

const admin = require('firebase-admin');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');
const { setGlobalOptions } = require('firebase-functions/v2');
const { collectExpiryUpdates } = require('./subscriptionExpiry');

if (!admin.apps.length) {
  admin.initializeApp();
}

const CLOUDFLARE_ACCOUNT_ID = defineSecret('CLOUDFLARE_ACCOUNT_ID');
const CLOUDFLARE_API_TOKEN = defineSecret('CLOUDFLARE_API_TOKEN');

setGlobalOptions({ region: 'us-central1', maxInstances: 5 });

const COMMON_OPTS = {
  secrets: [CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN],
  cors: true,
  // TODO_AUTH : passer à false et vérifier `request.auth` une fois Firebase Auth activé.
  invoker: 'public',
};

/** Vignette générée au milieu de la vidéo par défaut (modifiable côté client si besoin). */
const DEFAULT_THUMBNAIL_TIMESTAMP_PCT = 0.5;

function clampPct(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
}

/** POST https://api.cloudflare.com/.../stream/direct_upload → { uploadURL, uid } */
exports.getCloudflareDirectUploadUrl = onCall(COMMON_OPTS, async (request) => {
  const accountId = CLOUDFLARE_ACCOUNT_ID.value();
  const token = CLOUDFLARE_API_TOKEN.value();

  const maxDurationSeconds = Number(request?.data?.maxDurationSeconds) || 3600;
  const thumbnailTimestampPct = clampPct(
    request?.data?.thumbnailTimestampPct,
    DEFAULT_THUMBNAIL_TIMESTAMP_PCT,
  );

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/direct_upload`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        maxDurationSeconds,
        requireSignedURLs: false,
        allowedOrigins: ['*'],
        thumbnailTimestampPct,
      }),
    },
  );

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new HttpsError(
      'internal',
      `Cloudflare direct_upload failed (${res.status}) : ${JSON.stringify(json?.errors ?? json)}`,
    );
  }

  return {
    uid: json.result.uid,
    uploadURL: json.result.uploadURL,
    thumbnailTimestampPct,
  };
});

/**
 * POST https://api.cloudflare.com/.../stream/{uid}
 * Met à jour `thumbnailTimestampPct` (0..1) d'une vidéo déjà uploadée.
 * Cloudflare régénère la vignette canonique en quelques secondes.
 */
exports.updateCloudflareThumbnailTimestamp = onCall(COMMON_OPTS, async (request) => {
  const uid = String(request?.data?.uid ?? '').trim();
  if (!uid) {
    throw new HttpsError('invalid-argument', 'uid requis');
  }
  const pct = clampPct(request?.data?.pct, DEFAULT_THUMBNAIL_TIMESTAMP_PCT);

  const accountId = CLOUDFLARE_ACCOUNT_ID.value();
  const token = CLOUDFLARE_API_TOKEN.value();

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/${uid}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ thumbnailTimestampPct: pct }),
    },
  );

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new HttpsError(
      'internal',
      `Cloudflare POST stream/${uid} failed (${res.status}) : ${JSON.stringify(json?.errors ?? json)}`,
    );
  }
  return { ok: true, thumbnailTimestampPct: pct };
});

/** GET https://api.cloudflare.com/.../stream/{uid} → métadonnées + URLs de lecture. */
exports.getCloudflareVideoStatus = onCall(COMMON_OPTS, async (request) => {
  const uid = String(request?.data?.uid ?? '').trim();
  if (!uid) {
    throw new HttpsError('invalid-argument', 'uid requis');
  }

  const accountId = CLOUDFLARE_ACCOUNT_ID.value();
  const token = CLOUDFLARE_API_TOKEN.value();

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/${uid}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new HttpsError(
      'internal',
      `Cloudflare GET stream/{uid} failed (${res.status}) : ${JSON.stringify(json?.errors ?? json)}`,
    );
  }

  const r = json.result;
  return {
    uid: r.uid,
    readyToStream: !!r.readyToStream,
    duration: typeof r.duration === 'number' ? r.duration : null,
    preview: r.preview ?? null,
    hls: r.playback?.hls ?? null,
    dash: r.playback?.dash ?? null,
    status: r.status ?? null,
    thumbnail: r.thumbnail ?? null,
  };
});

/**
 * DELETE https://api.cloudflare.com/.../stream/{uid}
 * Tolère le 404 (vidéo déjà supprimée → considérée comme un succès idempotent).
 */
exports.deleteCloudflareVideo = onCall(COMMON_OPTS, async (request) => {
  const uid = String(request?.data?.uid ?? '').trim();
  if (!uid) {
    throw new HttpsError('invalid-argument', 'uid requis');
  }

  const accountId = CLOUDFLARE_ACCOUNT_ID.value();
  const token = CLOUDFLARE_API_TOKEN.value();

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream/${uid}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    },
  );

  if (res.status === 404) {
    return { ok: true, alreadyGone: true };
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new HttpsError(
      'internal',
      `Cloudflare DELETE stream/${uid} failed (${res.status}) : ${JSON.stringify(json?.errors ?? json)}`,
    );
  }
  return { ok: true };
});

/**
 * Tous les jours à minuit (Indian/Antananarivo) : passe en `expired` les souscriptions
 * `status: paid` dont paidAt + duree jours est dépassé.
 */
exports.expireSubscriptionsDaily = onSchedule(
  {
    schedule: '0 0 * * *',
    timeZone: 'Indian/Antananarivo',
    region: 'us-central1',
  },
  async () => {
    const db = admin.database();
    const snap = await db.ref('chiro/users').once('value');
    const users = snap.val() ?? {};
    const now = new Date();
    const { updates, expiredCount } = collectExpiryUpdates(users, now);

    if (Object.keys(updates).length === 0) {
      console.log('[expireSubscriptionsDaily] Aucune souscription à expirer.');
      return;
    }

    await db.ref().update(updates);
    console.log(`[expireSubscriptionsDaily] ${expiredCount} souscription(s) expirée(s).`);
  },
);
