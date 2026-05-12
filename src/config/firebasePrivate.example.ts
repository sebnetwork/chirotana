import type { FirebaseOptions } from 'firebase/app';

/**
 * Copie ce fichier : `cp src/config/firebasePrivate.example.ts src/config/firebasePrivate.ts`
 * puis remplace les valeurs par celles de la console Firebase (paramètres du projet).
 */
export const firebaseConfig: FirebaseOptions = {
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT.firebaseapp.com',
  databaseURL: 'https://YOUR_PROJECT.firebaseio.com',
  projectId: 'YOUR_PROJECT',
  storageBucket: 'YOUR_PROJECT.appspot.com',
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:xxxxxxxxxxxxxxxx',
};
