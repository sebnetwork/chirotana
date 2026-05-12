/**
 * Firebase SDK Web (modulaire), bundlé par Metro — même usage que la doc Web.
 *
 *  - `rtdb`  : Realtime Database
 *  - `auth`  : Authentication, persistance via AsyncStorage (l'utilisateur reste
 *    connecté entre les redémarrages de l'app).
 */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getDatabase, type Database } from 'firebase/database';
import {
  initializeAuth,
  // `getReactNativePersistence` n'est exposé que par l'entrée RN de @firebase/auth
  // (résolue par Metro via le champ `react-native`). TypeScript ne le voit pas
  // depuis le typage public, d'où le `// @ts-ignore`.
  // @ts-ignore
  getReactNativePersistence,
  type Auth,
} from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { firebaseConfig } from './firebasePrivate';

export const firebaseApp: FirebaseApp = initializeApp(firebaseConfig);

/** Instance Realtime Database (courses-ec4d7.firebaseio.com). */
export const rtdb: Database = getDatabase(firebaseApp);

/**
 * Auth persistant : `initializeAuth` doit être appelé une seule fois après `initializeApp`.
 * En cas de hot-reload pendant le dev, Firebase peut tomber sur une instance déjà créée :
 * on renvoie alors la précédente plutôt que de planter.
 */
let _auth: Auth;
try {
  _auth = initializeAuth(firebaseApp, {
    persistence: getReactNativePersistence(AsyncStorage),
  });
} catch (err) {
  if ((err as { code?: string })?.code === 'auth/already-initialized') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getAuth } = require('firebase/auth') as typeof import('firebase/auth');
    _auth = getAuth(firebaseApp);
  } else {
    throw err;
  }
}

export const auth: Auth = _auth;
