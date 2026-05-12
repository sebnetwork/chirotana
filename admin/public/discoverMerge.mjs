import { DEFAULT_DISCOVER_RTDB } from './discoverDefaults.mjs';

function clone(o) {
  try {
    return structuredClone(o);
  } catch {
    return JSON.parse(JSON.stringify(o));
  }
}

function asString(v) {
  return typeof v === 'string' ? v : '';
}

function asNum(v, d) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function isLegacyDiscoverShape(raw) {
  return raw && typeof raw === 'object' && Array.isArray(raw.tiles) && (!raw.pierre || typeof raw.pierre !== 'object');
}

function normalizeModal(raw, fallback) {
  if (!raw || typeof raw !== 'object') return clone(fallback);
  const r = raw;
  const skills = Array.isArray(r.skills)
    ? r.skills
        .map((x) => ({ label: typeof x === 'object' && x ? asString(x.label) : '' }))
        .filter((s) => s.label.length > 0)
    : clone(fallback.skills);
  const diplomasRaw = Array.isArray(r.diplomas) ? r.diplomas : [];
  const diplomas =
    diplomasRaw.length > 0
      ? diplomasRaw
          .map((x) =>
            typeof x === 'object' && x
              ? { title: asString(x.title), year: asString(x.year) }
              : { title: '', year: '' },
          )
          .filter((d) => d.title.length > 0)
      : clone(fallback.diplomas);
  const reviewsRaw = Array.isArray(r.reviews) ? r.reviews : [];
  const reviews =
    reviewsRaw.length > 0
      ? reviewsRaw
          .map((x) => {
            if (!x || typeof x !== 'object') return null;
            return {
              name: asString(x.name),
              role: asString(x.role),
              text: asString(x.text),
              rating: asNum(x.rating, 5),
            };
          })
          .filter((x) => x && (x.name.length > 0 || x.text.length > 0))
      : clone(fallback.reviews);

  return {
    tint: asString(r.tint) === 'lavender' ? 'lavender' : 'mint',
    name: asString(r.name).trim() || fallback.name,
    role: asString(r.role).trim() || fallback.role,
    bio: asString(r.bio).trim() || fallback.bio,
    avatarUrl: asString(r.avatarUrl).trim(),
    fallbackAsset: asString(r.fallbackAsset) === 'ando' ? 'ando' : 'pierre',
    heroKicker: asString(r.heroKicker).trim() || fallback.heroKicker,
    heroTitle: asString(r.heroTitle).trim() || fallback.heroTitle,
    heroBaseline: asString(r.heroBaseline).trim() || fallback.heroBaseline,
    skillsSectionTitle: asString(r.skillsSectionTitle).trim() || fallback.skillsSectionTitle,
    skillsSectionSub: asString(r.skillsSectionSub).trim() || fallback.skillsSectionSub,
    skills: skills.length > 0 ? skills : clone(fallback.skills),
    diplomasSectionTitle: asString(r.diplomasSectionTitle).trim() || fallback.diplomasSectionTitle,
    diplomasSectionSub: asString(r.diplomasSectionSub).trim() || fallback.diplomasSectionSub,
    diplomas: diplomas.length > 0 ? diplomas : clone(fallback.diplomas),
    reviewsSectionTitle: asString(r.reviewsSectionTitle).trim() || fallback.reviewsSectionTitle,
    reviewsSectionSub: asString(r.reviewsSectionSub).trim() || fallback.reviewsSectionSub,
    reviews: reviews.length > 0 ? reviews : clone(fallback.reviews),
  };
}

function normalizePractitioner(raw, fallback) {
  if (!raw || typeof raw !== 'object') return clone(fallback);
  const r = raw;
  const textCardTint = asString(r.textCardTint) === 'lavender' ? 'lavender' : 'mint';
  return {
    photoName: asString(r.photoName).trim() || fallback.photoName,
    photoRole: asString(r.photoRole).trim() || fallback.photoRole,
    photoImageUrl: asString(r.photoImageUrl).trim(),
    textCardTitle: asString(r.textCardTitle).trim() || fallback.textCardTitle,
    textCardBody: asString(r.textCardBody).trim() || fallback.textCardBody,
    textCardTint,
    textCardLarge: typeof r.textCardLarge === 'boolean' ? r.textCardLarge : Boolean(fallback.textCardLarge),
    modal: normalizeModal(r.modal, fallback.modal),
  };
}

function legacyToSplit(raw) {
  const d = clone(DEFAULT_DISCOVER_RTDB);
  const tiles = Array.isArray(raw.tiles) ? raw.tiles : [];
  const modals = raw.modals && typeof raw.modals === 'object' ? raw.modals : {};
  const t0 = tiles[0] && typeof tiles[0] === 'object' ? tiles[0] : {};
  const t1 = tiles[1] && typeof tiles[1] === 'object' ? tiles[1] : {};
  const t2 = tiles[2] && typeof tiles[2] === 'object' ? tiles[2] : {};
  const t3 = tiles[3] && typeof tiles[3] === 'object' ? tiles[3] : {};

  d.title = asString(raw.title).trim() || d.title;

  d.pierre = {
    ...d.pierre,
    photoName: asString(t0.name).trim() || d.pierre.photoName,
    photoRole: asString(t0.role).trim() || d.pierre.photoRole,
    photoImageUrl: asString(t0.imageUrl).trim(),
    textCardTitle: asString(t1.title).trim() || d.pierre.textCardTitle,
    textCardBody: asString(t1.body).trim() || d.pierre.textCardBody,
    textCardTint: asString(t1.tint) === 'lavender' ? 'lavender' : 'mint',
    textCardLarge: Boolean(t1.large),
    modal: normalizeModal(modals.pierre, d.pierre.modal),
  };

  d.ando = {
    ...d.ando,
    textCardTitle: asString(t2.title).trim() || d.ando.textCardTitle,
    textCardBody: asString(t2.body).trim() || d.ando.textCardBody,
    textCardTint: asString(t2.tint) === 'lavender' ? 'lavender' : 'mint',
    textCardLarge: Boolean(t2.large),
    photoName: asString(t3.name).trim() || d.ando.photoName,
    photoRole: asString(t3.role).trim() || d.ando.photoRole,
    photoImageUrl: asString(t3.imageUrl).trim(),
    modal: normalizeModal(modals.ando, d.ando.modal),
  };

  return d;
}

/**
 * Retourne un objet RTDB complet `{ title, pierre, ando }` pour l’admin et la sauvegarde.
 * Accepte l’ancien format `tiles` + `modals` et le convertit.
 */
export function mergeDiscoverRtdb(raw) {
  const base = clone(DEFAULT_DISCOVER_RTDB);
  if (!raw || typeof raw !== 'object') return base;
  if (isLegacyDiscoverShape(raw)) {
    return legacyToSplit(raw);
  }
  return {
    title: asString(raw.title).trim() || base.title,
    pierre: normalizePractitioner(raw.pierre, base.pierre),
    ando: normalizePractitioner(raw.ando, base.ando),
  };
}
