// K11-2a (#3042): køsperren foran en handling som låser kort — avslutt runden,
// cupen eller en cup-kamp, og trekk en spiller. Etter at kortet er låst, avviser
// serveren slagene som fortsatt står i køen, og slaget er tapt (kilde 11). Derfor
// tømmes køen først, og knappen er sperret til det som kan nå serveren, er framme.
//
// Mønsteret er scorekortets (`Scorecard.tsx`, #1370/#2219): tøm ved fokus, les
// køen hvert 1,5 sekund, og `null` (ikke lest ennå) sperrer. Regelen for hva som
// teller, bor i `lib/sync/queueScope.ts` (`isBlockingLock`): et avslag eller et
// element i karantene holder ikke igjen låsen, for det når aldri serveren ved å
// vente. Men et avslag fra før skjermen fikk fokus, kan skyldes en tilstand som
// er borte nå. Derfor teller avslag også (`isBlockingItem`) til en tømming er
// ferdig etter at skjermen fikk fokus. Da har elementene som regel fått ett
// forsøk til, men ikke alltid: se `drainedSince`.
// Hvert fokus teller på nytt, for en skjerm som Hjem for spillet blir stående
// montert under hullene hele runden. Scorecard
// bruker ikke denne hooken, bare `drainedSince` (K11-3): «Lever scorekort»
// slutter å vente på et avslag bare når slaget gjelder et kort leveringen ikke
// låser (`isBlockingDelivery`).
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  belongsToGame,
  belongsToPlayer,
  isBlockingItem,
  isBlockingLock,
  queueItemKey,
} from '../../../../lib/sync/queueScope';
import type { QueueItemBase } from '../../../../lib/sync/db';
import { getDb, listQueue, listTeeShotQueue } from '../data/db';
import { drainQueue, getLastDrain } from '../data/syncWorker';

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
    (narrow?.playerId == null || belongsToPlayer(item, waiting.gameIds, narrow.playerId));
  return { strokes: waiting.strokes.filter(keep).length, teeShots: waiting.teeShots.filter(keep).length };
}

/**
 * En tømming er ferdig etter `since` (ms). Det beviser ikke at hvert element
 * har fått et nytt forsøk: tømmingen stopper ved første nettfeil og setter
 * likevel stemplet (`data/syncWorker.ts`, #1954 D2), så elementene bak feilen
 * er ikke prøvd igjen og beholder sin gamle feil. Et eldre avslag der kan da
 * slutte å telle uten nytt forsøk. Scorekortet bruker den også (K11-3), med
 * sin egen regel for hva som teller.
 */
export function drainedSince(since: number | null): boolean {
  const last = getLastDrain();
  return since != null && last != null && Date.parse(last.at) >= since;
}

/**
 * Det som venter i omfanget `key` (spill-id-ene satt sammen); `null` når
 * omfanget ikke er kjent. Før en tømming er ferdig (`drained`), teller også et
 * avslag.
 */
async function readWaiting(key: string | null, drained: boolean): Promise<Waiting | null> {
  if (key == null) return null;
  // Ingen spill å låse: ingenting kan holde handlingen igjen, og køen leses ikke.
  if (key === '') return { key, gameIds: [], strokes: [], teeShots: [] };
  const games = key.split(SEP);
  const holds = (item: QueueItemBase) => (drained ? isBlockingLock(item, games) : isBlockingItem(item, games));
  const db = await getDb();
  const [strokes, teeShots] = await Promise.all([listQueue(db), listTeeShotQueue(db)]);
  return { key, gameIds: games, strokes: strokes.filter(holds), teeShots: teeShots.filter(holds) };
}

/** Samme lesing som sist: behold den gamle, så en lang liste ikke tegnes på nytt hvert 1,5 sekund. */
function keepIfSame(previous: Waiting | null, next: Waiting): Waiting {
  if (
    previous != null &&
    previous.key === next.key &&
    previous.strokes.map((item) => item.id).join() === next.strokes.map((item) => item.id).join() &&
    previous.teeShots.map((item) => item.id).join() === next.teeShots.map((item) => item.id).join()
  ) {
    return previous;
  }
  return next;
}

/**
 * `gameIds`: spillene handlingen låser kort i. `null` = ikke kjent ennå (skjermen
 * laster), og da er alt sperret. Tom liste = ingen sperre (for eksempel angring).
 */
export function useQueueGate(gameIds: readonly string[] | null): QueueGate {
  const scopeKey = gameIds == null ? null : gameIds.join(SEP);
  // Ingen kort å låse: køen verken tømmes eller leses (#3199).
  const idle = scopeKey === '';
  const scope = useRef<string | null>(null);
  useLayoutEffect(() => {
    scope.current = scopeKey;
  }, [scopeKey]);
  const [waiting, setWaiting] = useState<Waiting | null>(null);

  // Når skjermen sist fikk fokus: et avslag teller til en tømming er ferdig etter
  // dette. `null` før første fokus, og da teller avslag også.
  const focusedAt = useRef<number | null>(null);

  // Les med en gang og hvert 1,5 sekund. En feil lar forrige lesing stå: står den
  // på `null`, er knappen fortsatt sperret, og neste runde prøver igjen.
  useEffect(() => {
    if (idle) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await readWaiting(scopeKey, drainedSince(focusedAt.current));
        if (!cancelled && next) setWaiting((previous) => keepIfSame(previous, next));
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
  }, [scopeKey, idle]);

  // Tøm først, les så: slagene skal ut før kortet kan låses.
  useFocusEffect(
    useCallback(() => {
      if (idle) return;
      focusedAt.current = Date.now();
      let cancelled = false;
      const drainThenRead = async () => {
        await drainQueue('lås').catch(() => undefined);
        try {
          const next = await readWaiting(scope.current, drainedSince(focusedAt.current));
          if (!cancelled && next) setWaiting((previous) => keepIfSame(previous, next));
        } catch (err: unknown) {
          console.error('[useQueueGate] listQueue', err);
        }
      };
      void drainThenRead();
      return () => {
        cancelled = true;
      };
    }, [idle]),
  );

  const counts = useCallback(
    (narrow?: QueueGateNarrow) => {
      if (idle) return { strokes: 0, teeShots: 0 };
      return waiting == null || waiting.key !== scopeKey ? null : countWaiting(waiting, narrow);
    },
    [waiting, scopeKey, idle],
  );

  const confirmClear = useCallback(async (narrow?: QueueGateNarrow) => {
    try {
      const fresh = await readWaiting(scope.current, drainedSince(focusedAt.current));
      if (fresh == null) return false;
      setWaiting((previous) => keepIfSame(previous, fresh));
      return !isQueueBlocked(countWaiting(fresh, narrow));
    } catch (err: unknown) {
      console.error('[useQueueGate] listQueue', err);
      return false;
    }
  }, []);

  return { counts, confirmClear };
}
