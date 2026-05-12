/**
 * Suivi de progression utilisateur dans la Realtime Database.
 *
 * Schéma (sous `chiro/users/{userKey}`) :
 *   souscriptions/{pushKey} = {
 *     programId, programTitre, phone, paymentMethod, paid, date, status,
 *     slotsPercent/{slotKey} = 0..100
 *   }
 *     → la souscription d'un programme est ACTIVE dès qu'on trouve une entrée
 *       avec `programId` correspondant ET `paid === true` (validée par l'admin).
 *     → les entrées avec `paid !== true` et sans autre souscription payée pour
 *       le même programme apparaissent dans `pendingSubscriptionByProgram`.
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

/** Souscription non validée (`paid !== true`) la plus récente par programme. */
export type PendingSubscriptionByProgram = Record<string, { subId: string }>;

export type UserProgramsSnapshot = {
  slotsPercentByProgram: SlotsPercentByProgram;
  subscriptionsByProgram: SubscriptionsByProgram;
  pendingSubscriptionByProgram: PendingSubscriptionByProgram;
};

type RawUserSubscription = {
  programId?: string;
  paid?: boolean;
  date?: string;
  slotsPercent?: Record<string, number>;
} | null;

type RawUserNode = {
  souscriptions?: Record<string, RawUserSubscription>;
} | null;

type SelectedProgramSubscription = {
  paid: boolean;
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

      const paid = sub?.paid === true;
      const timestamp = Date.parse(sub?.date ?? '') || 0;
      const slotsPercent = (sub?.slotsPercent ?? {}) as Record<string, number>;

      if (paid) subscriptionsByProgram[pid] = true;

      const current = selectedByProgram[pid];
      const shouldReplace =
        !current ||
        (paid && !current.paid) ||
        (paid === current.paid && timestamp >= current.timestamp);
      if (shouldReplace) {
        selectedByProgram[pid] = { paid, timestamp, slotsPercent };
      }
    }

    const slotsPercentByProgram: SlotsPercentByProgram = {};
    for (const [pid, selected] of Object.entries(selectedByProgram)) {
      slotsPercentByProgram[pid] = selected.slotsPercent ?? {};
    }

    const pendingCandidates: Record<string, { subId: string; ts: number }> = {};
    for (const [subId, sub] of Object.entries(value.souscriptions ?? {})) {
      if (!sub || typeof sub !== 'object') continue;
      const pid = sub.programId;
      if (typeof pid !== 'string' || pid.length === 0) continue;
      if (subscriptionsByProgram[pid]) continue;
      if (sub.paid === true) continue;
      const ts = Date.parse(sub.date ?? '') || 0;
      const cur = pendingCandidates[pid];
      if (!cur || ts >= cur.ts) pendingCandidates[pid] = { subId, ts };
    }
    const pendingSubscriptionByProgram: PendingSubscriptionByProgram = {};
    for (const [pid, v] of Object.entries(pendingCandidates)) {
      pendingSubscriptionByProgram[pid] = { subId: v.subId };
    }

    onData({
      slotsPercentByProgram,
      subscriptionsByProgram,
      pendingSubscriptionByProgram,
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
    const paid = sub.paid === true;
    const ts = Date.parse(sub.date ?? '') || 0;
    const better =
      bestKey === null ||
      (paid && !bestPaid) ||
      (paid === bestPaid && ts >= bestTs);
    if (better) {
      bestKey = subKey;
      bestPaid = paid;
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

/** Créneaux (matin/soir) pour lesquels une `videoUrl` est définie dans le programme. */
export function listExistingSlotKeys(program: Program): SlotKey[] {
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
