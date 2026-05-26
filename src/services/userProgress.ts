/**
 * Suivi de progression utilisateur dans la Realtime Database.
 *
 * Schéma (sous `chiro/users/{userKey}`) :
 *   souscriptions/{pushKey} = {
 *     programId, programTitre, phone, paymentMethod, paid, date, status,
 *     slotsPercent/{slotKey} = 0..100
 *   }
 *     → la souscription d'un programme est ACTIVE dès qu'on trouve une entrée
 *       avec `programId` correspondant ET statut actif (`paid`, non expiré).
 *     → `expired` : statut `expired` ou durée dépassée (sans autre souscription active).
 *     → les demandes non validées apparaissent dans `pendingSubscriptionByProgram`.
 *
 * Règle métier : un slot est « fait » si sa position max ≥ 60. Un jour est
 * « fait » si ses deux slots (matin + soir) sont faits.
 */
import {
  get,
  onValue,
  ref,
  remove,
  runTransaction,
  type Unsubscribe,
} from 'firebase/database';

import { rtdb } from '../config/firebase';
import type { Program } from './programs';
import { flatSlotKey, isProgramFlat } from './programs';
import { isSubscriptionActive, resolveSubscriptionStatus } from './subscriptionStatus';

export const SLOT_DONE_THRESHOLD = 60;

export type SlotKey = string;

export function buildSlotKey(jour: number, periode: 'matin' | 'soir'): SlotKey {
  return `j${jour}_${periode}`;
}

/**
 * Récupère la clé Firebase de l'utilisateur dont `uid` correspond.
 *
 *  1. Tente d'abord `chiro/users/{uid}` (nouveau schéma — clé = uid auth).
 *  2. À défaut, scanne `chiro/users/*` à la recherche d'un champ `uid` égal
 *     (compat ancienne seed). Renvoie `null` si introuvable.
 */
export async function findUserKeyByUid(uid: string): Promise<string | null> {
  if (!uid) return null;
  const direct = await get(ref(rtdb, `chiro/users/${uid}`));
  if (direct.exists()) return uid;

  const snap = await get(ref(rtdb, 'chiro/users'));
  if (!snap.exists()) return null;
  const users = (snap.val() as Record<string, { uid?: string } | null>) ?? {};
  for (const [key, user] of Object.entries(users)) {
    if (user?.uid === uid) return key;
  }
  return null;
}

export type SlotsPercentByProgram = Record<string, Record<SlotKey, number>>;
export type SubscriptionsByProgram = Record<string, boolean>;

/** Souscription non validée la plus récente par programme. */
export type PendingSubscriptionByProgram = Record<string, { subId: string }>;

/** Souscription expirée la plus récente par programme (affichage pastille « Expiré »). */
export type ExpiredSubscriptionByProgram = Record<string, { subId: string }>;

/** Entrée `exercices_attributed` : id + date ISO d’attribution (admin). `addedAt` null = données historiques. */
export type AttributedExerciseRef = {
  id: string;
  addedAt: string | null;
};

export type UserProgramsSnapshot = {
  slotsPercentByProgram: SlotsPercentByProgram;
  subscriptionsByProgram: SubscriptionsByProgram;
  pendingSubscriptionByProgram: PendingSubscriptionByProgram;
  expiredSubscriptionByProgram: ExpiredSubscriptionByProgram;
  /** Vidéos `chiro/exercices` prescrites (`exercices_attributed`). */
  attributedExercises: AttributedExerciseRef[];
};

type RawUserSubscription = {
  programId?: string;
  paid?: boolean;
  status?: string;
  paidAt?: string;
  duree?: number;
  date?: string;
  slotsPercent?: Record<string, number>;
} | null;

type RawUserNode = {
  souscriptions?: Record<string, RawUserSubscription>;
  exercices_attributed?: unknown;
  exercies_attributed?: unknown;
} | null;

/** Lit `exercices_attributed` (ou `exercies_attributed`) : objets `{ id, addedAt }`, anciennes listes de strings, ou map booléenne. */
export function parseAttributedExercisesFromUserNode(value: unknown): AttributedExerciseRef[] {
  if (!value || typeof value !== 'object') return [];
  const v = value as Record<string, unknown>;
  const raw = v.exercices_attributed ?? v.exercies_attributed;
  if (Array.isArray(raw)) {
    const out: AttributedExerciseRef[] = [];
    for (const item of raw) {
      if (typeof item === 'string') {
        const id = item.trim();
        if (id) out.push({ id, addedAt: null });
        continue;
      }
      if (item && typeof item === 'object') {
        const o = item as Record<string, unknown>;
        const id = String(o.id ?? o.exerciseId ?? '').trim();
        if (!id) continue;
        const at = o.addedAt;
        const addedAt =
          typeof at === 'string' && at.trim().length > 0 ? at.trim() : null;
        out.push({ id, addedAt });
      }
    }
    return out;
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, val]) => val === true || val === 1 || val === '1')
      .map(([k]) => ({ id: k, addedAt: null as string | null }))
      .filter((e) => e.id.length > 0);
  }
  return [];
}

type SelectedProgramSubscription = {
  active: boolean;
  expired: boolean;
  timestamp: number;
  slotsPercent: Record<string, number>;
};

/**
 * Écoute en temps réel le noeud user complet pour reconstruire :
 *  - `slotsPercentByProgram`   : depuis `souscriptions/{subId}/slotsPercent`
 *  - `subscriptionsByProgram`  : déduit du tableau `souscriptions[]`
 *    (clé = `programId`, valeur = `true` dès qu'une entrée a `paid === true`).
 */
export function subscribeToUserPrograms(
  userKey: string,
  onData: (data: UserProgramsSnapshot) => void,
): Unsubscribe {
  const userRef = ref(rtdb, `chiro/users/${userKey}`);
  return onValue(userRef, (snap) => {
    const value = (snap.val() as RawUserNode) ?? {};

    const selectedByProgram: Record<string, SelectedProgramSubscription> = {};
    const subscriptionsByProgram: SubscriptionsByProgram = {};
    for (const sub of Object.values(value.souscriptions ?? {})) {
      const pid = sub?.programId;
      if (typeof pid !== 'string' || pid.length === 0) continue;

      const status = resolveSubscriptionStatus(sub);
      const active = status === 'paid';
      const expired = status === 'expired';
      const timestamp = Date.parse(sub?.date ?? '') || 0;
      const slotsPercent = (sub?.slotsPercent ?? {}) as Record<string, number>;

      if (active) subscriptionsByProgram[pid] = true;

      const current = selectedByProgram[pid];
      const rank = (s: SelectedProgramSubscription) =>
        (s.active ? 2 : 0) + (s.expired ? 1 : 0);
      const shouldReplace =
        !current ||
        rank({ active, expired, timestamp, slotsPercent }) >
          rank(current) ||
        (rank({ active, expired, timestamp, slotsPercent }) === rank(current) &&
          timestamp >= current.timestamp);
      if (shouldReplace) {
        selectedByProgram[pid] = { active, expired, timestamp, slotsPercent };
      }
    }

    const slotsPercentByProgram: SlotsPercentByProgram = {};
    for (const [pid, selected] of Object.entries(selectedByProgram)) {
      slotsPercentByProgram[pid] = selected.slotsPercent ?? {};
    }

    const pendingCandidates: Record<string, { subId: string; ts: number }> = {};
    const expiredCandidates: Record<string, { subId: string; ts: number }> = {};
    for (const [subId, sub] of Object.entries(value.souscriptions ?? {})) {
      if (!sub || typeof sub !== 'object') continue;
      const pid = sub.programId;
      if (typeof pid !== 'string' || pid.length === 0) continue;
      if (subscriptionsByProgram[pid]) continue;

      const status = resolveSubscriptionStatus(sub);
      const ts = Date.parse(sub.date ?? '') || 0;

      if (status === 'expired') {
        const cur = expiredCandidates[pid];
        if (!cur || ts >= cur.ts) expiredCandidates[pid] = { subId, ts };
        continue;
      }
      if (status !== 'pending') continue;

      const cur = pendingCandidates[pid];
      if (!cur || ts >= cur.ts) pendingCandidates[pid] = { subId, ts };
    }
    const pendingSubscriptionByProgram: PendingSubscriptionByProgram = {};
    for (const [pid, v] of Object.entries(pendingCandidates)) {
      pendingSubscriptionByProgram[pid] = { subId: v.subId };
    }
    const expiredSubscriptionByProgram: ExpiredSubscriptionByProgram = {};
    for (const [pid, v] of Object.entries(expiredCandidates)) {
      if (pendingSubscriptionByProgram[pid]) continue;
      expiredSubscriptionByProgram[pid] = { subId: v.subId };
    }

    const attributedExercises = parseAttributedExercisesFromUserNode(value);

    onData({
      slotsPercentByProgram,
      subscriptionsByProgram,
      pendingSubscriptionByProgram,
      expiredSubscriptionByProgram,
      attributedExercises,
    });
  });
}

/**
 * Supprime une demande de souscription en attente (`chiro/users/.../souscriptions/{subId}`).
 */
export async function cancelPendingSubscription(
  userKey: string,
  subId: string,
): Promise<void> {
  if (!userKey || !subId) return;
  await remove(ref(rtdb, `chiro/users/${userKey}/souscriptions/${subId}`));
}

/**
 * Met à jour la position max du curseur pour un slot donné.
 * Utilise une transaction : on n'écrase la valeur que si la nouvelle est strictement plus grande.
 */
export async function updateSlotCursor(
  userKey: string,
  programId: string,
  slotKey: SlotKey,
  percent: number,
): Promise<void> {
  if (!Number.isFinite(percent)) return;
  const safe = Math.max(0, Math.min(100, Math.round(percent)));
  const subKey = await findWritableSubscriptionKey(userKey, programId);
  if (!subKey) return;
  const slotRef = ref(
    rtdb,
    `chiro/users/${userKey}/souscriptions/${subKey}/slotsPercent/${slotKey}`,
  );
  await runTransaction(slotRef, (current) => {
    const c = typeof current === 'number' ? current : 0;
    return Math.max(c, safe);
  });
}

async function findWritableSubscriptionKey(
  userKey: string,
  programId: string,
): Promise<string | null> {
  const snap = await get(ref(rtdb, `chiro/users/${userKey}/souscriptions`));
  if (!snap.exists()) return null;
  const subs = (snap.val() as Record<string, RawUserSubscription>) ?? {};

  let bestKey: string | null = null;
  let bestPaid = false;
  let bestTs = -1;
  for (const [subKey, sub] of Object.entries(subs)) {
    if (!sub || sub.programId !== programId) continue;
    const active = isSubscriptionActive(sub);
    const ts = Date.parse(sub.date ?? '') || 0;
    const better =
      bestKey === null ||
      (active && !bestPaid) ||
      (active === bestPaid && ts >= bestTs);
    if (better) {
      bestKey = subKey;
      bestPaid = active;
      bestTs = ts;
    }
  }
  return bestKey;
}

export type ProgramProgress = {
  slotsPercent: Record<SlotKey, number>;
  completedSlots: Set<SlotKey>;
  completedDays: Set<number>;
  /** Moyenne des % max par créneau réellement présent (`videoUrl` non vide). */
  progressionPercent: number;
  hasAnyProgress: boolean;
  /** Nombre de créneaux matin/soir avec une vidéo dans le RTDB. */
  existingSlotCount: number;
};

/** Créneaux (matin/soir) ou entrées `flat_{id}` pour les programmes à vidéos libres. */
export function listExistingSlotKeys(program: Program): SlotKey[] {
  if (isProgramFlat(program)) {
    const vids = program.videos ?? {};
    return Object.keys(vids)
      .filter((k) => vids[k]?.videoUrl?.trim())
      .map((k) => flatSlotKey(k) as SlotKey);
  }
  const keys: SlotKey[] = [];
  for (const [dayStr, day] of Object.entries(program.jours ?? {})) {
    const j = Number(dayStr);
    if (!Number.isFinite(j) || !day) continue;
    const matinUrl = day.matin?.videoUrl?.trim();
    const soirUrl = day.soir?.videoUrl?.trim();
    if (matinUrl) keys.push(buildSlotKey(j, 'matin'));
    if (soirUrl) keys.push(buildSlotKey(j, 'soir'));
  }
  return keys;
}

/** Calcule l'agrégat de progression d'un programme à partir des slots stockés. */
export function computeProgramProgress(
  program: Program,
  slotsPercent: Record<SlotKey, number> | undefined,
): ProgramProgress {
  const safeSlots = slotsPercent ?? {};
  const existingKeys = listExistingSlotKeys(program);
  const existingSlotCount = existingKeys.length;

  const completedSlots = new Set<SlotKey>();
  for (const k of existingKeys) {
    const v = safeSlots[k];
    if (typeof v === 'number' && v >= SLOT_DONE_THRESHOLD) {
      completedSlots.add(k);
    }
  }

  const completedDays = new Set<number>();
  for (const [dayStr, day] of Object.entries(program.jours ?? {})) {
    const j = Number(dayStr);
    if (!Number.isFinite(j) || !day) continue;
    const hasMatin = Boolean(day.matin?.videoUrl?.trim());
    const hasSoir = Boolean(day.soir?.videoUrl?.trim());
    if (!hasMatin && !hasSoir) continue;

    let dayComplete = true;
    if (hasMatin) {
      const v = safeSlots[buildSlotKey(j, 'matin')] ?? 0;
      if (v < SLOT_DONE_THRESHOLD) dayComplete = false;
    }
    if (hasSoir) {
      const v = safeSlots[buildSlotKey(j, 'soir')] ?? 0;
      if (v < SLOT_DONE_THRESHOLD) dayComplete = false;
    }
    if (dayComplete) completedDays.add(j);
  }

  let sumPercent = 0;
  for (const k of existingKeys) {
    const v = safeSlots[k];
    sumPercent += typeof v === 'number' ? v : 0;
  }
  const progressionPercent =
    existingSlotCount > 0
      ? Math.round(sumPercent / existingSlotCount)
      : 0;

  const hasAnyProgress = Object.values(safeSlots).some(
    (v) => typeof v === 'number' && v > 0,
  );
  return {
    slotsPercent: safeSlots,
    completedSlots,
    completedDays,
    progressionPercent,
    hasAnyProgress,
    existingSlotCount,
  };
}
