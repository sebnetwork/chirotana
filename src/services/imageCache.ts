/**
 * Cache disque persistant pour les vignettes.
 *
 *  Stratégie sans dépendance native supplémentaire :
 *
 *   - On s'appuie sur le cache HTTP natif (NSURLCache iOS, Fresco Android).
 *     Sur iOS, sa capacité disque est passée à 256 Mo dans `AppDelegate.swift`.
 *
 *   - On retient en plus dans AsyncStorage la liste des URIs déjà vues.
 *     Au démarrage de l'app, on appelle `Image.prefetch()` sur l'ensemble
 *     pour rebrancher tout de suite le cache mémoire à partir du cache
 *     disque (et redownloader uniquement les rares qui auraient été évincées).
 *
 *  Côté `<Image>`, on utilise `cache="force-cache"` (iOS) pour préférer la
 *  version en cache disque même quand la connexion est lente.
 */
import { Image } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'chiro:thumbCacheKnownUris:v1';
/** Limite raisonnable pour ne pas écrire de méga blob dans AsyncStorage. */
const MAX_KNOWN_URIS = 400;

/** Set en RAM, source de vérité pendant la session. Hydraté au boot. */
const knownUris = new Set<string>();
let hydrated = false;
let pendingFlushTimer: ReturnType<typeof setTimeout> | null = null;

async function loadKnownUrisFromDisk(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

function flushKnownUrisSoon() {
  if (pendingFlushTimer) return;
  // Debounce : au plus une écriture toutes les 2 s.
  pendingFlushTimer = setTimeout(async () => {
    pendingFlushTimer = null;
    try {
      // Stocke au plus N entrées les plus récentes (FIFO ; Set conserve l'ordre d'insertion).
      const list = Array.from(knownUris).slice(-MAX_KNOWN_URIS);
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignoré — meilleur-effort.
    }
  }, 2000);
}

/**
 * À appeler une fois au démarrage de l'app : recharge la liste des URIs
 * connues, lance leur prefetch en parallèle (sans attendre).
 */
export async function bootstrapImageCache(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  const list = await loadKnownUrisFromDisk();
  for (const uri of list) {
    knownUris.add(uri);
  }
  // Pas d'await sur les prefetch : tout en arrière-plan.
  for (const uri of list) {
    Image.prefetch(uri).catch(() => {
      // Si l'URI a expiré (vignette régénérée Cloudflare avec ?v=…), on la retire.
      knownUris.delete(uri);
      flushKnownUrisSoon();
    });
  }
}

/**
 * Marque une URI comme « vue » + déclenche son prefetch si pas encore fait.
 * Idempotent : appelle ça aussi souvent que tu veux.
 */
export function rememberAndPrefetch(uri: string | null | undefined): void {
  if (!uri) return;
  if (knownUris.has(uri)) return;
  knownUris.add(uri);
  flushKnownUrisSoon();
  Image.prefetch(uri).catch(() => {
    knownUris.delete(uri);
    flushKnownUrisSoon();
  });
}
