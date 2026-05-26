/**
 * Service Firebase Auth (email + mot de passe) + bootstrap RTDB.
 */
import {
  createUserWithEmailAndPassword,
  deleteUser,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth';
import { get, ref, remove, set } from 'firebase/database';

import { auth, rtdb } from '../config/firebase';
import { findUserKeyByUid } from './userProgress';

export type SignupParams = {
  email: string;
  password: string;
  nom: string;
  prenom: string;
};

export type StoredUser = {
  uid: string;
  email: string;
  nom: string;
  prenom: string;
  signature?: string;
};

export async function signupWithEmail({
  email,
  password,
  nom,
  prenom,
}: SignupParams): Promise<User> {
  const trimmedEmail = email.trim();
  const trimmedNom = nom.trim();
  const trimmedPrenom = prenom.trim();

  const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
  const user = cred.user;

  const stored: StoredUser = {
    uid: user.uid,
    email: user.email ?? trimmedEmail,
    nom: trimmedNom,
    prenom: trimmedPrenom,
  };

  await set(ref(rtdb, `chiro/users/${user.uid}`), stored);
  return user;
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await ensureUserRtdbNode(cred.user);
  return cred.user;
}

export async function ensureUserRtdbNode(user: User): Promise<void> {
  const userRef = ref(rtdb, `chiro/users/${user.uid}`);
  const snap = await get(userRef);
  if (snap.exists()) return;

  await set(userRef, {
    uid: user.uid,
    email: user.email ?? '',
    nom: '',
    prenom: '',
  });
}

export async function logout(): Promise<void> {
  await fbSignOut(auth);
}

/**
 * Supprime le noeud RTDB utilisateur puis le compte Firebase Auth.
 * Déconnecte automatiquement l'utilisateur après suppression Auth.
 */
export async function deleteAccountCompletely(uid: string): Promise<void> {
  const current = auth.currentUser;
  if (!current || current.uid !== uid) {
    throw Object.assign(new Error('Session invalide. Reconnecte-toi puis réessaie.'), {
      code: 'auth/user-mismatch',
    });
  }

  const userKey = await findUserKeyByUid(uid);
  if (userKey) {
    await remove(ref(rtdb, `chiro/users/${userKey}`));
  }

  await deleteUser(current);
}

export async function sendResetPasswordEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

/** Mappe les codes d'erreur Firebase vers un message FR plus parlant. */
export function authErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Adresse email invalide.';
    case 'auth/email-already-in-use':
      return 'Cette adresse email est déjà utilisée.';
    case 'auth/weak-password':
      return 'Mot de passe trop faible (6 caractères minimum).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email ou mot de passe incorrect.';
    case 'auth/network-request-failed':
      return 'Connexion réseau impossible.';
    case 'auth/too-many-requests':
      return 'Trop de tentatives. Réessaye dans quelques minutes.';
    case 'auth/requires-recent-login':
      return 'Pour des raisons de sécurité, reconnecte-toi puis réessaie la suppression.';
    case 'auth/user-mismatch':
      return 'Session invalide. Reconnecte-toi puis réessaie.';
    default:
      return (err as { message?: string })?.message ?? 'Erreur inconnue.';
  }
}
