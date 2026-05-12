/**
 * Lecture du contenu éditorial des cartes de la page d'accueil + modals
 * "catégorie" depuis Realtime Database.
 *
 * Schéma RTDB attendu :
 *   chiro/homeCategories/{key}/
 *     order
 *     card  : { title, subtitle, image }
 *     modal : {
 *       hero, kicker, title, baseline, description,
 *       benefits[]  : { icon, title, body },
 *       practitioner: { name, role, avatar },
 *     }
 *
 * Pied de page contact (bas d'accueil app) : `chiro/footer` — voir `homeFooter.ts`.
 * Section « Découvrez-nous » + modals praticiens : `chiro/discover` — voir `homeDiscover.ts`.
 *
 * Les champs URL (`image`, `hero`, `avatar`) peuvent être vides : la couche UI
 * substitue alors les assets locaux par défaut.
 */
import { get, ref } from 'firebase/database';

import { rtdb } from '../config/firebase';

export type HomeCategoryKey = 'mobilite' | 'femme-enceinte' | string;

export type HomeCategoryBenefit = {
  icon: string;
  title: string;
  body: string;
};

export type HomeCategoryPractitioner = {
  name: string;
  role: string;
  avatar: string;
};

export type HomeCategoryCard = {
  title: string;
  subtitle: string;
  image: string;
};

export type HomeCategoryModal = {
  hero: string;
  kicker: string;
  title: string;
  baseline: string;
  description: string;
  benefits: HomeCategoryBenefit[];
  practitioner: HomeCategoryPractitioner;
};

export type HomeCategory = {
  key: HomeCategoryKey;
  order: number;
  card: HomeCategoryCard;
  modal: HomeCategoryModal;
};

const HOME_CATEGORIES_PATH = 'chiro/homeCategories';

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function normalizeBenefits(raw: unknown): HomeCategoryBenefit[] {
  if (!raw) return [];
  const entries = Array.isArray(raw)
    ? raw
    : typeof raw === 'object'
      ? Object.values(raw as Record<string, unknown>)
      : [];
  return entries
    .filter((b): b is Record<string, unknown> => !!b && typeof b === 'object')
    .map((b) => ({
      icon: asString(b.icon) || '✓',
      title: asString(b.title),
      body: asString(b.body),
    }))
    .filter((b) => b.title.length > 0 || b.body.length > 0);
}

function normalizeCategory(key: string, raw: any): HomeCategory | null {
  if (!raw || typeof raw !== 'object') return null;
  const card = raw.card ?? {};
  const modal = raw.modal ?? {};
  const practitioner = modal.practitioner ?? {};
  const orderNum = Number(raw.order);
  return {
    key,
    order: Number.isFinite(orderNum) ? orderNum : 999,
    card: {
      title: asString(card.title),
      subtitle: asString(card.subtitle),
      image: asString(card.image),
    },
    modal: {
      hero: asString(modal.hero),
      kicker: asString(modal.kicker),
      title: asString(modal.title),
      baseline: asString(modal.baseline),
      description: asString(modal.description),
      benefits: normalizeBenefits(modal.benefits),
      practitioner: {
        name: asString(practitioner.name),
        role: asString(practitioner.role),
        avatar: asString(practitioner.avatar),
      },
    },
  };
}

/**
 * Lecture one-shot (utilisé une fois à l'ouverture). On ne reste pas en
 * temps réel : ce contenu change peu et les cartes sont visibles dès le boot.
 */
export async function fetchHomeCategories(): Promise<HomeCategory[]> {
  const snap = await get(ref(rtdb, HOME_CATEGORIES_PATH));
  const value = snap.val() as Record<string, any> | null;
  if (!value) return [];
  return Object.entries(value)
    .map(([key, raw]) => normalizeCategory(key, raw))
    .filter((c): c is HomeCategory => c !== null)
    .sort((a, b) => a.order - b.order);
}
