/**
 * Lecture des programmes depuis Realtime Database (`/chiro/programs`).
 * Schéma attendu :
 * chiro/programs/{programId}/
 *   titre, photo, duree_jours, type
 *   jours/{1..N}/{matin|soir}/{titre, duree_minutes, videoUrl, vignette?}
 *
 * Variante « plat » (grossesse / allaitement) :
 *   structure: "flat"
 *   videos/{pushId}/{titre, duree_minutes, videoUrl, vignette?}
 *   Progression côté app : clés de slot `flat_{pushId}` dans souscriptions/.../slotsPercent.
 */
import { ref, onValue, type Unsubscribe } from 'firebase/database';

import { rtdb } from '../config/firebase';
import {
  mergeSubscriptionPackageModal,
  type SubscriptionPackageModalConfig,
} from './subscriptionPackageModal';

export type ProgramType = 'mobilite' | 'femme-enceinte' | string;

export type ProgramVideo = {
  titre: string;
  duree_minutes: number;
  videoUrl: string;
  /** URL image ; sinon vignette Cloudflare par défaut dérivée de `videoUrl`. */
  vignette?: string;
  /** Bust de cache pour la vignette Cloudflare quand elle est régénérée côté admin. */
  vignetteVersion?: number;
};

export type ProgramDay = {
  matin: ProgramVideo;
  soir: ProgramVideo;
};

export type Program = {
  id: string;
  titre: string;
  photo: string;
  duree_jours: number;
  type: ProgramType;
  /** Si `flat`, les vidéos sont dans `videos` (pas de grille jour matin/soir). */
  structure?: string;
  /** Vidéos libres (clés Firebase push), sans ordre imposé côté métier. */
  videos?: Record<string, ProgramVideo>;
  jours: Record<string, ProgramDay>;
  /** Contenu du modal « package » avant souscription (défauts si absent en RTDB). */
  subscriptionPackageModal: SubscriptionPackageModalConfig;
};

/** Préfixe des clés de progression pour les programmes `structure === "flat"`. */
export const FLAT_SLOT_PREFIX = 'flat_';

export function flatSlotKey(videoKey: string): string {
  return `${FLAT_SLOT_PREFIX}${videoKey}`;
}

export function isProgramFlat(program: Program): boolean {
  return program.structure === 'flat';
}

function normalizeVideos(raw: unknown): Record<string, ProgramVideo> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, ProgramVideo> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    out[k] = normalizeProgramVideo(v);
  }
  return out;
}

const PROGRAMS_PATH = 'chiro/programs';

function normalizeProgramVideo(raw: any): ProgramVideo {
  const titre = String(raw?.titre ?? '');
  const duree_minutes = Number(raw?.duree_minutes ?? 0);
  const videoUrl = String(raw?.videoUrl ?? '');
  const vig = raw?.vignette;
  const versionRaw = Number(raw?.vignetteVersion);
  const vignetteVersion = Number.isFinite(versionRaw) && versionRaw > 0 ? versionRaw : undefined;
  const base: ProgramVideo = { titre, duree_minutes, videoUrl };
  if (typeof vig === 'string' && vig.trim() !== '') base.vignette = vig.trim();
  if (vignetteVersion !== undefined) base.vignetteVersion = vignetteVersion;
  return base;
}

function normalizeJours(raw: any): Record<string, ProgramDay> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, ProgramDay> = {};
  for (const [key, day] of Object.entries(raw as Record<string, any>)) {
    if (!day || typeof day !== 'object') continue;
    out[key] = {
      matin: normalizeProgramVideo((day as any).matin),
      soir: normalizeProgramVideo((day as any).soir),
    };
  }
  return out;
}

export type ThumbnailSize = {
  /** Hauteur de cible en pixels — Cloudflare resize côté CDN. */
  height?: number;
  /** Largeur de cible en pixels — optionnelle (Cloudflare déduit avec ratio). */
  width?: number;
  /** `crop` (par défaut) garde un ratio uniforme et coupe au centre. */
  fit?: 'crop' | 'contain' | 'cover' | 'scale-down' | 'pad';
  /** Position dans la vidéo (ex : `2s`). */
  time?: string;
  /** Cache-buster (ajouté tel quel en query param `v`). */
  version?: number;
};

/**
 * Vignette par défaut Cloudflare Stream : même sous-domaine `customer-*` + id 32 car. que dans l’URL de la vidéo.
 *
 * On envoie systématiquement des paramètres de resize : la vignette native d'une vidéo
 * Stream est rendue à la résolution de la source (souvent 1080p). En passant par
 * `?height=…&fit=crop`, le CDN renvoie une image beaucoup plus légère (gain 4–10×).
 *
 * Doc Cloudflare : https://developers.cloudflare.com/stream/viewing-videos/displaying-thumbnails/
 */
export function defaultCloudflareThumbnailUrl(
  videoUrl: string,
  size?: ThumbnailSize,
): string | null {
  const u = videoUrl?.trim();
  if (!u) return null;
  const idMatch = u.match(/cloudflarestream\.com\/([a-f0-9]{32})/i);
  const hostMatch = u.match(/https?:\/\/(customer-[^/]+)\.cloudflarestream\.com/i);
  if (!idMatch || !hostMatch) return null;

  const height = size?.height ?? 540; // hauteur par défaut, suffisante en @3x
  const fit = size?.fit ?? 'crop';
  const parts: string[] = [`height=${height}`, `fit=${fit}`];
  if (size?.width) parts.push(`width=${size.width}`);
  if (size?.time) parts.push(`time=${encodeURIComponent(size.time)}`);
  if (size?.version) parts.push(`v=${size.version}`);

  return `https://${hostMatch[1]}.cloudflarestream.com/${idMatch[1]}/thumbnails/thumbnail.jpg?${parts.join('&')}`;
}

/** Image affichée sur la carte : `vignette` RTDB si présente, sinon thumbnail Cloudflare, sinon `null` (asset local côté UI). */
export function resolveProgramVideoCoverUri(
  video: ProgramVideo,
  size?: ThumbnailSize,
): string | null {
  const custom = video.vignette?.trim();
  if (custom) return custom;
  return defaultCloudflareThumbnailUrl(video.videoUrl, {
    ...size,
    version: size?.version ?? video.vignetteVersion,
  });
}

function normalizeProgram(id: string, raw: any): Program | null {
  if (!raw || typeof raw !== 'object') return null;
  const subRaw =
    raw.subscriptionPackageModal && typeof raw.subscriptionPackageModal === 'object'
      ? (raw.subscriptionPackageModal as Record<string, unknown>)
      : null;
  const structureRaw = String(raw.structure ?? '').trim();
  return {
    id,
    titre: String(raw.titre ?? ''),
    photo: String(raw.photo ?? ''),
    duree_jours: Number(raw.duree_jours ?? 0),
    type: String(raw.type ?? '') as ProgramType,
    structure: structureRaw || undefined,
    videos: normalizeVideos(raw.videos),
    jours: normalizeJours(raw.jours),
    subscriptionPackageModal: mergeSubscriptionPackageModal(subRaw),
  };
}

/** Liste de tous les programmes, en temps réel. */
export function subscribeToPrograms(
  onData: (programs: Program[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const programsRef = ref(rtdb, PROGRAMS_PATH);
  return onValue(
    programsRef,
    (snap) => {
      const value = snap.val() as Record<string, any> | null;
      if (!value) {
        onData([]);
        return;
      }
      const list = Object.entries(value)
        .map(([id, raw]) => normalizeProgram(id, raw))
        .filter((p): p is Program => p !== null);
      onData(list);
    },
    (err) => onError?.(err as unknown as Error),
  );
}

/** Liste ordonnée des numéros de jours d'un programme (vide si programme « plat »). */
export function getDayNumbers(program: Program): number[] {
  if (isProgramFlat(program)) return [];
  return Object.keys(program.jours)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
}

export type MainThemeFilter = 'mobilite' | 'femme-enceinte';

/** Filtre thèmes accueil : grossesse + allaitement avec femme-enceinte. */
export function programMatchesMainTheme(program: Program, theme: MainThemeFilter): boolean {
  if (theme === 'mobilite') return program.type === 'mobilite';
  return (
    program.type === 'femme-enceinte' ||
    program.type === 'grossesse' ||
    program.type === 'allaitement'
  );
}

/** Entrées `videos` pour l’UI (tri des clés uniquement). */
export function listFlatVideoEntries(program: Program): { key: string; video: ProgramVideo }[] {
  if (!isProgramFlat(program)) return [];
  const vids = program.videos ?? {};
  return Object.entries(vids)
    .map(([key, video]) => ({ key, video }))
    .sort((a, b) => a.key.localeCompare(b.key, 'fr'));
}
