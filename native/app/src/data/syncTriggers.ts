// Native N2 (#1823): speil av `startSyncListener` i webbens syncWorker.
//
// Web lytter på window-eventene `online` og `focus` pluss et 30 s-intervall.
// I appen er motstykkene expo-network (nett tilbake) og AppState (appen kommer
// i forgrunnen); intervallet og oppstarts-drainen er like.
import {
  addNetworkStateListener,
  getNetworkStateAsync,
  type NetworkState,
} from 'expo-network';
import { AppState, type AppStateStatus } from 'react-native';
import { addSignInRenewedListener } from './signInRenewal';
import { drainQueue } from './syncWorker';

const DRAIN_INTERVAL_MS = 30_000;

/**
 * Optimistisk true til første nett-lesing svarer: en falsk «offline» ville
 * parkert realtime-gjenoppbygging før appen i det hele tatt har sjekket.
 */
let connected = true;

const onlineListeners = new Set<() => void>();
const connectivityListeners = new Set<(online: boolean) => void>();

/** Siste kjente nett-status. Realtime bruker den til å parkere retries. */
export function isDeviceOnline(): boolean {
  return connected;
}

/**
 * Fyr når nettet kommer tilbake — motstykket til webbens
 * `window.addEventListener('online', ...)`.
 */
export function addOnlineListener(listener: () => void): () => void {
  onlineListeners.add(listener);
  return () => {
    onlineListeners.delete(listener);
  };
}

/**
 * #2348: fyr ved hver endring i nett-statusen, både når nettet går og når det
 * kommer tilbake. Lagringsbrikka på hullsiden sier «Du har ikke dekning her.»
 * bare når telefonen selv melder at den er uten nett.
 */
export function addConnectivityListener(listener: (online: boolean) => void): () => void {
  connectivityListeners.add(listener);
  return () => {
    connectivityListeners.delete(listener);
  };
}

/**
 * Fyr når appen kommer i forgrunnen — motstykket til webbens
 * `window.addEventListener('focus', ...)`, som `RealtimeMount` bruker til å
 * hente alle slag på nytt (#1980). Lytter direkte på AppState, så den virker
 * uavhengig av om drain-triggerne er startet.
 */
export function addForegroundListener(listener: () => void): () => void {
  const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
    if (state === 'active') listener();
  });
  return () => {
    sub.remove();
  };
}

function applyNetworkState(state: NetworkState): void {
  // iOS-forbeholdet fra expo-network: `isInternetReachable` er der bare et ekko
  // av `isConnected`, så `isConnected` ER signalet. Ukjent (undefined) leses som
  // tilkoblet — heller en drain for mye enn en kø som står stille.
  const next = state.isConnected ?? true;
  const changed = next !== connected;
  const cameBack = next && !connected;
  connected = next;
  if (changed) {
    for (const listener of connectivityListeners) {
      // En lytter som kaster, skal aldri stoppe drainen når nettet er tilbake.
      try {
        listener(next);
      } catch {
        // Lytteren eier sin egen feil.
      }
    }
  }
  if (!cameBack) return;
  for (const listener of onlineListeners) listener();
  void drainQueue('nett tilbake');
}

let stopActive: (() => void) | null = null;

/**
 * Start alle drain-triggerne. Idempotent — et nytt kall mens de kjører gir
 * tilbake den samme stopp-funksjonen i stedet for å doble lytterne.
 */
export function startSyncTriggers(): () => void {
  if (stopActive) return stopActive;

  // En hendelse som kommer før den første lesingen er svart, er nyere enn lesingen.
  let eventSeen = false;
  const networkSub = addNetworkStateListener((state) => {
    eventSeen = true;
    applyNetworkState(state);
  });

  const appStateSub = AppState.addEventListener(
    'change',
    (state: AppStateStatus) => {
      if (state === 'active') void drainQueue('app i forgrunnen');
    },
  );

  const interval = setInterval(() => {
    void drainQueue('intervall');
  }, DRAIN_INTERVAL_MS);

  // #3044: slagene som ventet på en fornyet innlogging.
  const removeRenewed = addSignInRenewedListener(() => {
    void drainQueue('innloggingen er fornyet');
  });

  // Les nett-status én gang så flagget ikke står optimistisk feil, og ta en
  // drain med det samme (webbens «try once on bootstrap»).
  void getNetworkStateAsync()
    .then((state) => {
      if (!eventSeen) applyNetworkState(state);
    })
    .catch(() => {
      // Klarer vi ikke lese nettstatus, står det optimistiske flagget — en
      // mislykket drain er billigere enn en kø som aldri prøver.
    });
  void drainQueue('oppstart');

  const stop = () => {
    networkSub.remove();
    appStateSub.remove();
    clearInterval(interval);
    removeRenewed();
    stopActive = null;
  };
  stopActive = stop;
  return stop;
}
