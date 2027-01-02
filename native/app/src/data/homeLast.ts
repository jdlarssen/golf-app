// #3199: det Hjem sist visste om spilleren og sluttspillene, så navnet, handicapet og
// raden «Sluttspill» står også etter en kald start uten nett. Spillene har sin egen
// lagring (`homeList.ts`).
//
// Ligger i `cache_entries`, som tømmes når en annen logger inn på telefonen
// (`localOwner.ts`). Id-en står i raden også, og et svar lagres bare mens den samme
// spilleren er innlogget (#1877, se `refreshHomeCards`).
import type { MyKnockout } from '../../../../lib/knockout/wire';
import { currentDeviceUserId } from '../supabase';
import { getCacheEntry, getDb, putCacheEntry, withTxn } from './db';
import type { OwnProfile } from './profile';

/** Det av profilen toppen på Hjem viser. Resten legges ikke på telefonen. */
export type HomeProfile = Pick<OwnProfile, 'name' | 'hcpIndex' | 'handicapUpdatedAt'>;

interface HomeLast {
  profile: HomeProfile;
  knockouts: MyKnockout[];
}

/** Økes når formen på en av verdiene endres: en eldre rad leses da som ingen rad. */
const PAYLOAD_VERSION = 1;

const cacheKey = (key: keyof HomeLast) => `home-${key}`;

/** Det telefonen sist visste, eller `undefined`. */
export async function loadHomeLast<K extends keyof HomeLast>(
  key: K,
  userId: string,
): Promise<HomeLast[K] | undefined> {
  const entry = await getCacheEntry(await getDb(), cacheKey(key));
  if (!entry) return undefined;
  try {
    const stored = JSON.parse(entry.payload) as { v?: unknown; userId?: unknown; value: HomeLast[K] } | null;
    return stored?.v === PAYLOAD_VERSION && stored.userId === userId ? stored.value : undefined;
  } catch {
    return undefined;
  }
}

/** Husk et ferskt svar til neste gang. */
export async function keepHomeLast<K extends keyof HomeLast>(key: K, userId: string, value: HomeLast[K]): Promise<void> {
  // Leses etter hentingen: spilleren kan ha logget ut mens den gikk.
  if ((await currentDeviceUserId()) !== userId) return;
  const payload = JSON.stringify({ v: PAYLOAD_VERSION, userId, value: 'hcpIndex' in value ? shownOf(value) : value });
  await withTxn((txn) =>
    putCacheEntry(txn, { key: cacheKey(key), payload, fetchedAt: new Date().toISOString() }),
  );
}

const shownOf = ({ name, hcpIndex, handicapUpdatedAt }: HomeProfile): HomeProfile => ({
  name,
  hcpIndex,
  handicapUpdatedAt,
});
