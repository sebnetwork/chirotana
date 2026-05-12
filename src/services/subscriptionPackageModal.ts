/**
 * Contenu éditorial du modal « package » de souscription pour un programme.
 *
 * RTDB : `chiro/programs/{programId}/subscriptionPackageModal`
 */
export type SubscriptionPackageModalConfig = {
  bullets: string[];
  /** Utiliser `{{name}}` pour insérer le praticien du programme (Pierre / Ando). */
  prescribedLineTemplate: string;
  priceValue: string;
  priceHint: string;
  /** Texte avant le nom en bas du modal (ex. « Programmes et exercices effectués par »). */
  footerPrefix: string;
  subscribeButtonLabel: string;
  closeButtonLabel: string;
  /** Avatar optionnel par type de programme (URL HTTPS). Vide = asset local. */
  avatarUrlByType: {
    mobilite: string;
    'femme-enceinte': string;
  };
};

export const DEFAULT_SUBSCRIPTION_PACKAGE_MODAL: SubscriptionPackageModalConfig = {
  bullets: [
    '14 vidéos Matin / Soir',
    'Suivis de votre progression',
    '1 appareil uniquement',
  ],
  prescribedLineTemplate: 'Exercices adaptés prescrits par {{name}}',
  priceValue: '120.000 Ar',
  priceHint: 'pour 10 jours',
  footerPrefix: 'Programmes et exercices effectués par',
  subscribeButtonLabel: 'Souscrire',
  closeButtonLabel: 'Fermer',
  avatarUrlByType: {
    mobilite: '',
    'femme-enceinte': '',
  },
};

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function normalizeBullets(raw: unknown): string[] {
  if (!raw) return [...DEFAULT_SUBSCRIPTION_PACKAGE_MODAL.bullets];
  const arr = Array.isArray(raw) ? raw : Object.values(raw as Record<string, unknown>);
  const lines = arr
    .map((x) => String(x ?? '').trim())
    .filter((s) => s.length > 0);
  return lines.length > 0 ? lines : [...DEFAULT_SUBSCRIPTION_PACKAGE_MODAL.bullets];
}

function pickOptionalString(raw: Record<string, unknown> | null, key: string, fallback: string): string {
  if (raw && key in raw && typeof raw[key] === 'string') return raw[key] as string;
  return fallback;
}

export function mergeSubscriptionPackageModal(
  raw: Record<string, unknown> | null,
): SubscriptionPackageModalConfig {
  const d = DEFAULT_SUBSCRIPTION_PACKAGE_MODAL;
  const av = raw?.avatarUrlByType;
  const avObj =
    av && typeof av === 'object'
      ? (av as Record<string, unknown>)
      : {};
  return {
    bullets: normalizeBullets(raw?.bullets),
    prescribedLineTemplate: pickOptionalString(raw, 'prescribedLineTemplate', d.prescribedLineTemplate),
    priceValue: pickOptionalString(raw, 'priceValue', d.priceValue),
    priceHint: pickOptionalString(raw, 'priceHint', d.priceHint),
    footerPrefix: pickOptionalString(raw, 'footerPrefix', d.footerPrefix),
    subscribeButtonLabel: pickOptionalString(raw, 'subscribeButtonLabel', d.subscribeButtonLabel),
    closeButtonLabel: pickOptionalString(raw, 'closeButtonLabel', d.closeButtonLabel),
    avatarUrlByType: {
      mobilite: asString(avObj.mobilite),
      'femme-enceinte': asString(avObj['femme-enceinte']),
    },
  };
}

export function applyPrescribedTemplate(template: string, practitionerName: string): string {
  const t = template.trim();
  if (!t) return '';
  return t.replace(/\{\{\s*name\s*\}\}/gi, practitionerName);
}
