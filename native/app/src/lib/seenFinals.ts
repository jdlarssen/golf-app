// #3199: hvilke fire telefonen sist sa fra om at spiller finalen og
// bronsefinalen, per runde. `FinalsChangedNotice` sammenligner med kortet nå.
//
// Lageret i minnet deles av skjermene som ligger oppå hverandre, som
// `sunlight.ts`: et varsel lukket på scorekortet er borte på hullsiden under.
// Lagringen er best-effort. Feiler lesingen, regnes finalistene som nye, og da
// sier varselet ingenting.
import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY_PREFIX = 'torny:finals:';
const keyFor = (gameId: string) => KEY_PREFIX + gameId;

const memory = new Map<string, string | null>();
const listeners = new Set<() => void>();

function remember(gameId: string, finals: string | null): void {
  memory.set(gameId, finals);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

async function load(gameId: string): Promise<void> {
  if (memory.has(gameId)) return;
  const stored = await AsyncStorage.getItem(keyFor(gameId)).catch(() => null);
  if (!memory.has(gameId)) remember(gameId, stored);
}

export function rememberFinals(gameId: string, finals: string): void {
  remember(gameId, finals);
  AsyncStorage.setItem(keyFor(gameId), finals).catch(() => undefined);
}

/** Glemmer finalistene i alle runder, for neste bruker av telefonen. Kaster aldri. */
export async function forgetSeenFinals(): Promise<void> {
  memory.clear();
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(KEY_PREFIX));
    if (keys.length > 0) await AsyncStorage.removeMany(keys);
  } catch {
    // Som ellers her: lagringen er best-effort.
  }
}

/** `undefined` til telefonen er lest, `null` når den ikke har noen finalister for runden. */
export function useSeenFinals(gameId: string): string | null | undefined {
  useEffect(() => void load(gameId), [gameId]);
  return useSyncExternalStore(subscribe, () => memory.get(gameId));
}
