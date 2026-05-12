/**
 * Section « Découvrez-nous » + modals « En savoir plus » (accueil).
 *
 * RTDB (recommandé) :
 *   chiro/discover/title        — titre de section (ex. « Découvrez-nous »)
 *   chiro/discover/pierre       — tuile photo + tuile texte + contenu modal Pierre
 *   chiro/discover/ando         — idem pour Ando
 *
 * Ancien format monolithique (`tiles` + `modals` à la racine) est encore accepté
 * pour compatibilité temporaire.
 */
import { get, ref } from 'firebase/database';
import type { ImageSourcePropType } from 'react-native';

import { rtdb } from '../config/firebase';

const DISCOVER_PATH = 'chiro/discover';

export type DiscoverTileKind = 'photo' | 'text';

export type DiscoverTextTint = 'mint' | 'lavender';

export type DiscoverTilePhoto = {
  kind: 'photo';
  name: string;
  role: string;
  imageUrl: string;
  fallbackAsset: 'pierre' | 'ando';
};

export type DiscoverTileText = {
  kind: 'text';
  tint: DiscoverTextTint;
  title: string;
  body: string;
  modalKey: string;
  large?: boolean;
};

export type DiscoverTile = DiscoverTilePhoto | DiscoverTileText;

export type DiscoverModalSkill = { label: string };
export type DiscoverModalDiploma = { title: string; year: string };
export type DiscoverModalReview = { name: string; role: string; text: string; rating: number };

export type DiscoverModalProfile = {
  tint: DiscoverTextTint;
  name: string;
  role: string;
  bio: string;
  avatarUrl: string;
  fallbackAsset: 'pierre' | 'ando';
  heroKicker: string;
  heroTitle: string;
  heroBaseline: string;
  skillsSectionTitle: string;
  skillsSectionSub: string;
  skills: DiscoverModalSkill[];
  diplomasSectionTitle: string;
  diplomasSectionSub: string;
  diplomas: DiscoverModalDiploma[];
  reviewsSectionTitle: string;
  reviewsSectionSub: string;
  reviews: DiscoverModalReview[];
};

/** Données RTDB par praticien (sous `chiro/discover/pierre` ou `.../ando`). */
export type DiscoverPractitionerRtdb = {
  photoName: string;
  photoRole: string;
  photoImageUrl: string;
  textCardTitle: string;
  textCardBody: string;
  textCardTint: DiscoverTextTint;
  textCardLarge: boolean;
  modal: DiscoverModalProfile;
};

export type HomeDiscoverConfig = {
  title: string;
  tiles: DiscoverTile[];
  modals: Record<string, DiscoverModalProfile>;
};

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function asNum(v: unknown, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function asBool(v: unknown, d: boolean): boolean {
  if (typeof v === 'boolean') return v;
  return d;
}

const PIERRE_MODAL_DEFAULT: DiscoverModalProfile = {
  tint: 'mint',
  name: 'Pierre Monin',
  role: 'Chiropracteur · Spécialiste mobilité & souplesse',
  bio:
    'Chiropracteur diplômé, spécialisé en mobilité et en souplesse articulaire, Pierre accompagne ses patients dans la prévention des douleurs cervicales et dorsales, avec une approche progressive et concrète, pensée pour la vie quotidienne.',
  avatarUrl: '',
  fallbackAsset: 'pierre',
  heroKicker: 'PRATICIEN · MOBILITÉ',
  heroTitle: 'Reprenez le contrôle de\nvotre mobilité',
  heroBaseline:
    'Programmes Matin & Soir conçus par Pierre Monin pour relâcher les tensions et regagner en amplitude, jour après jour.',
  skillsSectionTitle: 'Mes compétences',
  skillsSectionSub: 'Des expertises ciblées pour un accompagnement précis.',
  skills: [
    { label: 'Mobilité cervicale' },
    { label: 'Souplesse articulaire' },
    { label: 'Posturologie' },
    { label: 'Méthode McKenzie' },
    { label: 'Étirements actifs' },
    { label: 'Renforcement profond' },
    { label: 'Protocole Mulligan' },
    { label: 'Prévention dos / cou' },
  ],
  diplomasSectionTitle: 'Diplômes & certifications',
  diplomasSectionSub: 'Une formation continue, validée et reconnue.',
  diplomas: [
    { title: 'Doctorat en chiropratique (DC)', year: '2017' },
    { title: 'Certification Mulligan Concept', year: '2020' },
    { title: 'Formation McKenzie A & B', year: '2021' },
    { title: 'DU Posturologie clinique', year: '2022' },
  ],
  reviewsSectionTitle: "Ils m'ont fait confiance",
  reviewsSectionSub: 'Des patients qui retrouvent confiance en leur corps, à leur rythme.',
  reviews: [
    {
      name: 'Sophie L.',
      role: '34 ans, télétravailleuse',
      text:
        "En 10 jours j'ai retrouvé une mobilité que je n'avais plus depuis des années. Les séances sont claires et faciles à intégrer dans la journée.",
      rating: 5,
    },
    {
      name: 'Marc D.',
      role: '42 ans, sportif amateur',
      text: 'Pierre est exceptionnel : programme structuré, progressif, et vraiment efficace. Je recommande à 100%.',
      rating: 5,
    },
    {
      name: 'Hugo R.',
      role: '38 ans, manager',
      text:
        "Je me suis abonné au programme mobilité cervicale après plusieurs mois de tensions. Résultat dès la 2ème semaine.",
      rating: 5,
    },
    {
      name: 'Camille T.',
      role: '29 ans, danseuse',
      text: "Approche super pédagogique, on comprend ce qu'on fait et pourquoi. Mes douleurs cervicales ont nettement diminué.",
      rating: 5,
    },
  ],
};

const ANDO_MODAL_DEFAULT: DiscoverModalProfile = {
  tint: 'lavender',
  name: 'Ando Andriantsitohaina',
  role: 'Chiropracticienne · Spécialiste grossesse & allaitement',
  bio:
    'Chiropracticienne diplômée, spécialisée en accompagnement des femmes enceintes et des bébés, Ando guide les futures et jeunes mamans à travers des séances douces, adaptées à chaque trimestre et au post-partum, dans le confort de leur foyer.',
  avatarUrl: '',
  fallbackAsset: 'ando',
  heroKicker: 'PRATICIENNE · GROSSESSE / ALLAITEMENT',
  heroTitle: 'Vivez votre maternité\nen confiance',
  heroBaseline:
    'Programmes doux et bienveillants conçus par Ando Andriantsitohaina pour la grossesse, le post-partum et le bien-être de bébé.',
  skillsSectionTitle: 'Mes compétences',
  skillsSectionSub: 'Des expertises ciblées pour un accompagnement précis.',
  skills: [
    { label: 'Ajustements doux & sécurisés' },
    { label: 'Webster Technique' },
    { label: 'Bassin & sacrum' },
    { label: 'Chiropratique pédiatrique' },
    { label: 'Sciatique de grossesse' },
    { label: 'Post-partum vertébral' },
    { label: 'Maux de dos prénatals' },
    { label: 'Bébé : coliques & sommeil' },
  ],
  diplomasSectionTitle: 'Diplômes & certifications',
  diplomasSectionSub: 'Une formation continue, validée et reconnue.',
  diplomas: [
    { title: 'Doctorat en chiropratique (DC)', year: '2018' },
    { title: 'Certification ICPA — chiropratique pédiatrique & périnatale', year: '2020' },
    { title: 'Formation Webster Technique (femmes enceintes)', year: '2021' },
    { title: 'Formation portage physiologique & nourrisson', year: '2024' },
  ],
  reviewsSectionTitle: "Ils m'ont fait confiance",
  reviewsSectionSub: 'Des patientes qui retrouvent confiance en leur corps, à leur rythme.',
  reviews: [
    {
      name: 'Élodie F.',
      role: '29 ans, future maman',
      text: "Ando m'a accompagnée pendant toute ma grossesse. Bienveillante, à l'écoute, et d'une grande compétence.",
      rating: 5,
    },
    {
      name: 'Lucie M.',
      role: '31 ans, jeune maman',
      text:
        "L'application est simple, les programmes sont sérieux et adaptés au post-partum. C'est un vrai accompagnement à la maison.",
      rating: 5,
    },
    {
      name: 'Marina B.',
      role: '27 ans, 2ème trimestre',
      text: 'Les séances douces m’ont vraiment aidée à soulager mes lombaires. Je me sens beaucoup mieux et plus sereine.',
      rating: 5,
    },
    {
      name: 'Hanitra R.',
      role: '33 ans, post-partum',
      text: "Ando est une perle. Les exercices sont progressifs, je reprends confiance en mon corps après l'accouchement.",
      rating: 5,
    },
  ],
};

const PIERRE_SIDE_DEFAULT: Omit<DiscoverPractitionerRtdb, 'modal'> & { modal: DiscoverModalProfile } = {
  photoName: 'Pierre Monin',
  photoRole: 'Spécialiste en mobilité',
  photoImageUrl: '',
  textCardTitle: 'Précis et adaptable',
  textCardBody: "Des soins ajustés en moins de 72h. Un accompagnement qui s'adapte à votre rythme.",
  textCardTint: 'mint',
  textCardLarge: false,
  modal: { ...PIERRE_MODAL_DEFAULT },
};

const ANDO_SIDE_DEFAULT: Omit<DiscoverPractitionerRtdb, 'modal'> & { modal: DiscoverModalProfile } = {
  photoName: 'Ando Andriantsitohaina',
  photoRole: 'Spécialiste grossesse & allaitement',
  photoImageUrl: '',
  textCardTitle: 'Approche humaine',
  textCardBody: 'Des protocoles clairs, bienveillants et efficaces pour toute la famille.',
  textCardTint: 'lavender',
  textCardLarge: true,
  modal: { ...ANDO_MODAL_DEFAULT },
};

export const DEFAULT_HOME_DISCOVER: HomeDiscoverConfig = {
  title: 'Découvrez-nous',
  tiles: [
    {
      kind: 'photo',
      name: PIERRE_SIDE_DEFAULT.photoName,
      role: PIERRE_SIDE_DEFAULT.photoRole,
      imageUrl: PIERRE_SIDE_DEFAULT.photoImageUrl,
      fallbackAsset: 'pierre',
    },
    {
      kind: 'text',
      tint: PIERRE_SIDE_DEFAULT.textCardTint,
      title: PIERRE_SIDE_DEFAULT.textCardTitle,
      body: PIERRE_SIDE_DEFAULT.textCardBody,
      modalKey: 'pierre',
      large: PIERRE_SIDE_DEFAULT.textCardLarge,
    },
    {
      kind: 'text',
      tint: ANDO_SIDE_DEFAULT.textCardTint,
      title: ANDO_SIDE_DEFAULT.textCardTitle,
      body: ANDO_SIDE_DEFAULT.textCardBody,
      modalKey: 'ando',
      large: ANDO_SIDE_DEFAULT.textCardLarge,
    },
    {
      kind: 'photo',
      name: ANDO_SIDE_DEFAULT.photoName,
      role: ANDO_SIDE_DEFAULT.photoRole,
      imageUrl: ANDO_SIDE_DEFAULT.photoImageUrl,
      fallbackAsset: 'ando',
    },
  ],
  modals: {
    pierre: { ...PIERRE_MODAL_DEFAULT },
    ando: { ...ANDO_MODAL_DEFAULT },
  },
};

function normalizeModal(raw: unknown, fallback: DiscoverModalProfile): DiscoverModalProfile {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const r = raw as Record<string, unknown>;
  const tint = asString(r.tint) === 'lavender' ? 'lavender' : 'mint';
  const fallbackAsset = asString(r.fallbackAsset) === 'ando' ? 'ando' : 'pierre';
  const skills = Array.isArray(r.skills)
    ? (r.skills as unknown[])
        .map((x) => ({ label: typeof x === 'object' && x ? asString((x as Record<string, unknown>).label) : '' }))
        .filter((s) => s.label.length > 0)
    : [...fallback.skills];
  const diplomasRaw = Array.isArray(r.diplomas) ? r.diplomas : [];
  const diplomas =
    diplomasRaw.length > 0
      ? diplomasRaw
          .map((x) =>
            typeof x === 'object' && x
              ? { title: asString((x as Record<string, unknown>).title), year: asString((x as Record<string, unknown>).year) }
              : { title: '', year: '' },
          )
          .filter((d) => d.title.length > 0)
      : [...fallback.diplomas];
  const reviewsRaw = Array.isArray(r.reviews) ? r.reviews : [];
  const reviews =
    reviewsRaw.length > 0
      ? reviewsRaw
          .map((x) => {
            if (!x || typeof x !== 'object') return null;
            const o = x as Record<string, unknown>;
            return {
              name: asString(o.name),
              role: asString(o.role),
              text: asString(o.text),
              rating: asNum(o.rating, 5),
            };
          })
          .filter((x): x is DiscoverModalReview => x != null && (x.name.length > 0 || x.text.length > 0))
      : [...fallback.reviews];

  return {
    tint,
    name: asString(r.name).trim() || fallback.name,
    role: asString(r.role).trim() || fallback.role,
    bio: asString(r.bio).trim() || fallback.bio,
    avatarUrl: asString(r.avatarUrl).trim(),
    fallbackAsset,
    heroKicker: asString(r.heroKicker).trim() || fallback.heroKicker,
    heroTitle: asString(r.heroTitle).trim() || fallback.heroTitle,
    heroBaseline: asString(r.heroBaseline).trim() || fallback.heroBaseline,
    skillsSectionTitle: asString(r.skillsSectionTitle).trim() || fallback.skillsSectionTitle,
    skillsSectionSub: asString(r.skillsSectionSub).trim() || fallback.skillsSectionSub,
    skills: skills.length > 0 ? skills : [...fallback.skills],
    diplomasSectionTitle: asString(r.diplomasSectionTitle).trim() || fallback.diplomasSectionTitle,
    diplomasSectionSub: asString(r.diplomasSectionSub).trim() || fallback.diplomasSectionSub,
    diplomas: diplomas.length > 0 ? diplomas : [...fallback.diplomas],
    reviewsSectionTitle: asString(r.reviewsSectionTitle).trim() || fallback.reviewsSectionTitle,
    reviewsSectionSub: asString(r.reviewsSectionSub).trim() || fallback.reviewsSectionSub,
    reviews: reviews.length > 0 ? reviews : [...fallback.reviews],
  };
}

function mergePractitionerSide(
  raw: unknown,
  defaults: Omit<DiscoverPractitionerRtdb, 'modal'> & { modal: DiscoverModalProfile },
): DiscoverPractitionerRtdb {
  if (!raw || typeof raw !== 'object') {
    return {
      photoName: defaults.photoName,
      photoRole: defaults.photoRole,
      photoImageUrl: defaults.photoImageUrl,
      textCardTitle: defaults.textCardTitle,
      textCardBody: defaults.textCardBody,
      textCardTint: defaults.textCardTint,
      textCardLarge: defaults.textCardLarge,
      modal: { ...defaults.modal },
    };
  }
  const r = raw as Record<string, unknown>;
  const tint = asString(r.textCardTint) === 'lavender' ? 'lavender' : 'mint';
  return {
    photoName: asString(r.photoName).trim() || defaults.photoName,
    photoRole: asString(r.photoRole).trim() || defaults.photoRole,
    photoImageUrl: asString(r.photoImageUrl).trim(),
    textCardTitle: asString(r.textCardTitle).trim() || defaults.textCardTitle,
    textCardBody: asString(r.textCardBody).trim() || defaults.textCardBody,
    textCardTint: tint,
    textCardLarge: typeof r.textCardLarge === 'boolean' ? r.textCardLarge : defaults.textCardLarge,
    modal: normalizeModal(r.modal, defaults.modal),
  };
}

function normalizeTiles(raw: unknown): DiscoverTile[] {
  const d = DEFAULT_HOME_DISCOVER.tiles;
  if (!Array.isArray(raw)) return d.map((t) => ({ ...t })) as DiscoverTile[];
  const out: DiscoverTile[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const kind = asString(o.kind) === 'text' ? 'text' : 'photo';
    if (kind === 'text') {
      const tint = asString(o.tint) === 'lavender' ? 'lavender' : 'mint';
      out.push({
        kind: 'text',
        tint,
        title: asString(o.title),
        body: asString(o.body),
        modalKey: asString(o.modalKey) || 'pierre',
        large: Boolean(o.large),
      });
    } else {
      const fb = asString(o.fallbackAsset) === 'ando' ? 'ando' : 'pierre';
      out.push({
        kind: 'photo',
        name: asString(o.name),
        role: asString(o.role),
        imageUrl: asString(o.imageUrl),
        fallbackAsset: fb,
      });
    }
  }
  return out.length > 0 ? (out as DiscoverTile[]) : (d.map((t) => ({ ...t })) as DiscoverTile[]);
}

function normalizeModals(raw: unknown): Record<string, DiscoverModalProfile> {
  const base = {
    pierre: { ...PIERRE_MODAL_DEFAULT },
    ando: { ...ANDO_MODAL_DEFAULT },
  };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  return {
    pierre: normalizeModal(obj.pierre, base.pierre),
    ando: normalizeModal(obj.ando, base.ando),
  };
}

function isLegacyDiscoverShape(raw: Record<string, unknown>): boolean {
  return Array.isArray(raw.tiles) && (!raw.pierre || typeof raw.pierre !== 'object');
}

function mergeFromLegacy(raw: Record<string, unknown>): HomeDiscoverConfig {
  return {
    title: asString(raw.title).trim() || DEFAULT_HOME_DISCOVER.title,
    tiles: normalizeTiles(raw.tiles),
    modals: normalizeModals(raw.modals),
  };
}

function mergeFromSplit(raw: Record<string, unknown>): HomeDiscoverConfig {
  const title = asString(raw.title).trim() || DEFAULT_HOME_DISCOVER.title;
  const pierre = mergePractitionerSide(raw.pierre, PIERRE_SIDE_DEFAULT);
  const ando = mergePractitionerSide(raw.ando, ANDO_SIDE_DEFAULT);
  return {
    title,
    tiles: [
      {
        kind: 'photo',
        name: pierre.photoName,
        role: pierre.photoRole,
        imageUrl: pierre.photoImageUrl,
        fallbackAsset: 'pierre',
      },
      {
        kind: 'text',
        tint: pierre.textCardTint,
        title: pierre.textCardTitle,
        body: pierre.textCardBody,
        modalKey: 'pierre',
        large: pierre.textCardLarge,
      },
      {
        kind: 'text',
        tint: ando.textCardTint,
        title: ando.textCardTitle,
        body: ando.textCardBody,
        modalKey: 'ando',
        large: ando.textCardLarge,
      },
      {
        kind: 'photo',
        name: ando.photoName,
        role: ando.photoRole,
        imageUrl: ando.photoImageUrl,
        fallbackAsset: 'ando',
      },
    ],
    modals: {
      pierre: pierre.modal,
      ando: ando.modal,
    },
  };
}

export function mergeHomeDiscover(raw: Record<string, unknown> | null): HomeDiscoverConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      title: DEFAULT_HOME_DISCOVER.title,
      tiles: DEFAULT_HOME_DISCOVER.tiles.map((t) => ({ ...t })) as DiscoverTile[],
      modals: {
        pierre: { ...PIERRE_MODAL_DEFAULT },
        ando: { ...ANDO_MODAL_DEFAULT },
      },
    };
  }
  if (isLegacyDiscoverShape(raw)) {
    return mergeFromLegacy(raw);
  }
  return mergeFromSplit(raw);
}

export async function fetchHomeDiscover(): Promise<HomeDiscoverConfig> {
  const snap = await get(ref(rtdb, DISCOVER_PATH));
  return mergeHomeDiscover(snap.val() as Record<string, unknown> | null);
}

export function discoverImageSource(
  url: string | undefined,
  fallback: 'pierre' | 'ando',
): ImageSourcePropType {
  const u = url?.trim() ?? '';
  if (u.length > 0) return { uri: u };
  return fallback === 'ando' ? require('../../assets/ando.jpeg') : require('../../assets/pierre.jpeg');
}
