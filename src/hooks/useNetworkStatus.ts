import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

const REACHABILITY_URL = 'https://clients3.google.com/generate_204';
const RETRY_INTERVAL_SEC = 10;
const REQUEST_TIMEOUT_MS = 4000;

export const RETRY_INTERVAL_SECONDS = RETRY_INTERVAL_SEC;

async function probeNetwork(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const res = await fetch(REACHABILITY_URL, {
      method: 'HEAD',
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

/** Interprète l'état NetInfo : `false` = hors ligne, `true` = en ligne, `null` = incertain. */
function netInfoSaysOffline(state: NetInfoState): boolean {
  if (state.isConnected === false) return true;
  if (state.isInternetReachable === false) return true;
  return false;
}

function netInfoSaysOnline(state: NetInfoState): boolean {
  return state.isConnected === true && state.isInternetReachable === true;
}

export type NetworkStatusState = {
  /** `null` = premier test en cours (pas de modal). */
  isConnected: boolean | null;
  retryCountdown: number;
  isReconnecting: boolean;
};

export function useNetworkStatus(): NetworkStatusState {
  const [isConnected, setIsConnected] = useState<boolean | null>(null);
  const [retryCountdown, setRetryCountdown] = useState(RETRY_INTERVAL_SEC);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const checkInFlight = useRef(false);
  const secondsLeftRef = useRef(RETRY_INTERVAL_SEC);

  const runProbe = useCallback(async (): Promise<boolean> => {
    if (checkInFlight.current) {
      return false;
    }
    checkInFlight.current = true;
    setIsReconnecting(true);
    try {
      const netState = await NetInfo.fetch();
      if (netInfoSaysOffline(netState)) {
        setIsConnected(false);
        return false;
      }
      const ok = await probeNetwork();
      setIsConnected(ok);
      return ok;
    } finally {
      setIsReconnecting(false);
      checkInFlight.current = false;
    }
  }, []);

  // Réaction immédiate quand l'utilisateur coupe le Wi‑Fi / données (NetInfo).
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      if (netInfoSaysOffline(state)) {
        setIsConnected(false);
        secondsLeftRef.current = RETRY_INTERVAL_SEC;
        setRetryCountdown(RETRY_INTERVAL_SEC);
        return;
      }
      if (netInfoSaysOnline(state)) {
        void runProbe();
      }
    });
    return unsubscribe;
  }, [runProbe]);

  // Compteur 10 → 1 chaque seconde + sonde réseau toutes les 10 s (même si l'app pensait être en ligne).
  useEffect(() => {
    secondsLeftRef.current = RETRY_INTERVAL_SEC;
    setRetryCountdown(RETRY_INTERVAL_SEC);

    void runProbe();

    const tick = setInterval(() => {
      const next = secondsLeftRef.current - 1;
      if (next <= 0) {
        secondsLeftRef.current = RETRY_INTERVAL_SEC;
        setRetryCountdown(RETRY_INTERVAL_SEC);
        void runProbe();
      } else {
        secondsLeftRef.current = next;
        setRetryCountdown(next);
      }
    }, 1000);

    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        secondsLeftRef.current = RETRY_INTERVAL_SEC;
        setRetryCountdown(RETRY_INTERVAL_SEC);
        void runProbe();
      }
    });

    return () => {
      clearInterval(tick);
      sub.remove();
    };
  }, [runProbe]);

  return { isConnected, retryCountdown, isReconnecting };
}
