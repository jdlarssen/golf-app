// native/app/src/data/termsGate.ts
// #3019: avgjørelsen bak `TermsGate` — skal vilkårsspørsmålet vises? Samme form
// som `aiConsentGate.ts`.
//
// Spørsmålet kommer én gang per versjon, når spilleren ikke har godtatt den.
// Porten slipper spilleren inn ved tvil (uten nett, lesefeil, lesing som
// henger), og spørsmålet kommer neste gang appen starter med nett. Uten nett
// kan ingen skrive noe andre ser, så ingen tekst slipper ut uten et ja.
//
// - **Husket svar.** Har enheten sett et ja for denne brukeren og versjonen,
//   leses det ikke igjen.
// - **Ekte nettstatus.** `getNetworkStateAsync` spør telefonen nå.
// - **Tak på lesingen.** Henger lesingen, slipper porten spilleren inn.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getNetworkStateAsync } from 'expo-network';
import { TERMS_VERSION, fetchTermsAccepted } from './terms';

/** Hvor lenge porten venter på svaret før den slipper spilleren inn. */
export const TERMS_READ_TIMEOUT_MS = 5_000;

const KEY_PREFIX = 'torny:terms-accepted:';

const keyFor = (userId: string, version: number) => `${KEY_PREFIX}v${version}:${userId}`;

/** Husk at denne brukeren har godtatt versjonen. Kaster aldri. */
export async function rememberTermsAccepted(userId: string, version = TERMS_VERSION): Promise<void> {
  try {
    await AsyncStorage.setItem(keyFor(userId, version), '1');
  } catch (err) {
    console.error('[termsGate] kunne ikke huske svaret', err);
  }
}

/**
 * Glem alle ja enheten husker, for alle brukere. Kalles når kontoen slettes i
 * appen (`data/account.ts`), som AI-svaret. Kaster aldri.
 */
export async function forgetTermsAnswers(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(KEY_PREFIX));
    if (keys.length > 0) await AsyncStorage.removeMany(keys);
  } catch (err) {
    console.error('[termsGate] kunne ikke glemme svarene', err);
  }
}

async function remembered(userId: string, version: number): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(keyFor(userId, version))) === '1';
  } catch {
    return false;
  }
}

async function deviceOffline(): Promise<boolean> {
  try {
    const state = await getNetworkStateAsync();
    return state.isConnected === false;
  } catch {
    return false;
  }
}

/** `true` når spørsmålet skal vises, ellers `false` (porten slipper inn). Kaster aldri. */
export async function termsStepFor(
  userId: string,
  { timeoutMs = TERMS_READ_TIMEOUT_MS, version = TERMS_VERSION }: { timeoutMs?: number; version?: number } = {},
): Promise<boolean> {
  if (await remembered(userId, version)) return false;
  if (await deviceOffline()) return false;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
  });
  const read = fetchTermsAccepted(userId, version).catch((err: unknown) => {
    console.error('[termsGate] svaret kunne ikke leses', err);
    return 'failed' as const;
  });
  const result = await Promise.race([read, timeout]);
  clearTimeout(timer);

  if (result === 'timeout' || result === 'failed') return false;
  if (result) {
    await rememberTermsAccepted(userId, version);
    return false;
  }
  return true;
}
