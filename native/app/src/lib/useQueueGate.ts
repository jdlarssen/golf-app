// K11-2a (#3042): køsperren foran en handling som låser kort — avslutt runden,
// cupen eller en cup-kamp, og trekk en spiller. Etter at kortet er låst, avviser
// serveren slagene som fortsatt står i køen, og slaget er tapt (kilde 11). Derfor
// tømmes køen først, og knappen er sperret til det som kan nå serveren, er framme.
//
// Mønsteret er scorekortets (`Scorecard.tsx`, #1370/#2219): tøm ved fokus, les
// køen hvert 1,5 sekund, og `null` (ikke lest ennå) sperrer. Regelen for hva som
// teller, bor i `lib/sync/queueScope.ts` (`isBlockingLock`, `isBlockingForPlayer`):
// et avslag eller et element i karantene holder ikke igjen låsen, for det når
// aldri serveren ved å vente. Scorecard bruker ikke denne hooken; «Lever
// scorekort» venter fortsatt på alt som ikke står i karantene.
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  belongsToGame,
  isBlockingForPlayer,
  isBlockingLock,
  queueItemKey,
} from '../../../../lib/sync/queueScope';
import type { QueueItemBase } from '../../../../lib/sync/db';
import { getDb, listQueue, listTeeShotQueue } from '../data/db';
import { drainQueue } from '../data/syncWorker';

/** Samme takt som scorekortets kø-vakt. */
export const QUEUE_GATE_POLL_MS = 1500;

export interface QueueCounts {
  strokes: number;
  teeShots: number;
}

/** Snevrer sperren inn til én kamp (cup-kampen) eller én spiller (arrangøren trekker en annen). */
export interface QueueGateNarrow {
  gameId?: string;
  playerId?: string;
}

export interface QueueGate {
  /** Slag og utslag som venter i omfanget; `null` til køen er lest, og da er knappen sperret. */
  counts: (narrow?: QueueGateNarrow) => QueueCounts | null;
  /**
   * Leser køen én gang til rett før kallet. Sann bare når ingenting i omfanget
   * venter: et trykk mellom to lesinger skal ikke låse et kort over et slag i køen.
   */
  confirmClear: (narrow?: QueueGateNarrow) => Promise<boolean>;
}

/** Sant mens sperren holder handlingen igjen: køen er ikke lest, eller noe venter. */
export function isQueueBlocked(counts: QueueCounts | null): boolean {
  return counts == null || counts.strokes + counts.teeShots > 0;
}

type Waiting = {
  /** Omfanget lesingen gjaldt; en telling for et annet omfang sperrer. */
  key: string;
  gameIds: readonly string[];
  strokes: readonly QueueItemBase[];
  teeShots: readonly QueueItemBase[];
};

const SEP = '|';

function countWaiting(waiting: Waiting, narrow: QueueGateNarrow | undefined): QueueCounts {
  const keep = (item: QueueItemBase) =>
    (narrow?.gameId == null || belongsToGame(queueItemKey(item), narrow.gameId)) &&
    (narrow?.playerId == null || isBlockingForPlayer(item, waiting.gameIds, narrow.playerId));
  return { strokes: waiting.strokes.filter(keep).length, teeShots: waiting.teeShots.filter(keep).length };
}

/** Det som venter i omfanget `key` (spill-id-ene satt sammen); `null` når omfanget ikke er kjent. */
async function readWaiting(key: string | null): Promise<Waiting | null> {
  if (key == null) return null;
  // Ingen spill å låse: ingenting kan holde handlingen igjen, og køen leses ikke.
  if (key === '') return { key, gameIds: [], strokes: [], teeShots: [] };
  const games = key.split(SEP);
  const db = await getDb();
  const [strokes, teeShots] = await Promise.all([listQueue(db), listTeeShotQueue(db)]);
  return {
    key,
    gameIds: games,
    strokes: strokes.filter((item) => isBlockingLock(item, games)),
    teeShots: teeShots.filter((item) => isBlockingLock(item, games)),
  };
}

/**
 * `gameIds`: spillene handlingen låser kort i. `null` = ikke kjent ennå (skjermen
 * laster), og da er alt sperret. Tom liste = ingen sperre (for eksempel angring).
 */
export function useQueueGate(gameIds: readonly string[] | null): QueueGate {
  const scopeKey = gameIds == null ? null : gameIds.join(SEP);
  const scope = useRef<string | null>(null);
  useLayoutEffect(() => {
    scope.current = scopeKey;
  }, [scopeKey]);
  const [waiting, setWaiting] = useState<Waiting | null>(null);

  // Les med en gang og hvert 1,5 sekund. En feil lar forrige lesing stå: står den
  // på `null`, er knappen fortsatt sperret, og neste runde prøver igjen.
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await readWaiting(scopeKey);
        if (!cancelled && next) setWaiting(next);
      } catch (err: unknown) {
        console.error('[useQueueGate] listQueue', err);
      }
    };
    void tick();
    const interval = setInterval(() => {
      void tick();
    }, QUEUE_GATE_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [scopeKey]);

  // Tøm først, les så: slagene skal ut før kortet kan låses.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const drainThenRead = async () => {
        await drainQueue('lås').catch(() => undefined);
        try {
          const next = await readWaiting(scope.current);
          if (!cancelled && next) setWaiting(next);
        } catch (err: unknown) {
          console.error('[useQueueGate] listQueue', err);
        }
      };
      void drainThenRead();
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const counts = useCallback(
    (narrow?: QueueGateNarrow) =>
      waiting == null || waiting.key !== scopeKey ? null : countWaiting(waiting, narrow),
    [waiting, scopeKey],
  );

  const confirmClear = useCallback(async (narrow?: QueueGateNarrow) => {
    try {
      const fresh = await readWaiting(scope.current);
      if (fresh == null) return false;
      setWaiting(fresh);
      return !isQueueBlocked(countWaiting(fresh, narrow));
    } catch (err: unknown) {
      console.error('[useQueueGate] listQueue', err);
      return false;
    }
  }, []);

  return { counts, confirmClear };
}
