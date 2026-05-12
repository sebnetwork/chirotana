/**
 * Service Firebase Auth (email + mot de passe) + bootstrap RTDB.
 *
 *  - `signup` : crée le compte, puis le noeud `chiro/users/{uid}` minimal
 *    (uid, email, nom, prenom). On NE pré-remplit plus de map `programs` :
 *    la souscription par programme est désormais déduite du tableau
 *    `souscriptions[]` (créé à la demande quand l'utilisateur souscrit).
 *  - `login`  : connexion classique.
 *  - `logout` : déconnexion.
 */
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth';
import { get, ref, set } from 'firebase/database';

import { auth, rtdb } from '../config/firebase';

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
  /** Identifiant d’installation (react-native-device-info), défini à la finalisation souscription. */
  signature?: string;
};

/**
 * Crée le compte Firebase Auth et l'entrée RTDB associée.
 * Si l'écriture RTDB échoue après création du compte, le compte n'est PAS supprimé
 * (on laisse l'utilisateur retenter une connexion qui re-bootstrappera son noeud).
 */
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

/**
 * Si un user Firebase existe mais que son noeud RTDB a été perdu (ex : ré-import de la base
 * pendant le dev), on le re-créé à la connexion (sans `programs`).
 */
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

/** Envoie un email de réinitialisation du mot de passe Firebase Auth. */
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
    default:
      return (err as { message?: string })?.message ?? 'Erreur inconnue.';
  }
}
