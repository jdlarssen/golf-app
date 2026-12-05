'use client';

import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { useTranslations } from 'next-intl';
import { useLiveQuery } from 'dexie-react-hooks';
import { localDb, type QueueItemBase } from '@/lib/sync/db';
import { belongsToPlayer, isBlockingItem, isBlockingLock } from '@/lib/sync/queueScope';
import { drainQueue, getLastDrainAt } from '@/lib/sync/syncWorker';
import { SubmitButton } from '@/components/ui/SubmitButton';

export type QueueLockScope = {
  /**
   * The games whose cards the action locks. A stroke or tee shot this browser
   * still has queued for one of them holds the action. Empty: nothing to lock.
   */
  gameIds: readonly string[];
  /**
   * The organiser withdraws another player: only that player's card is
   * locked, so only strokes for it count (`belongsToPlayer`). Omitted when the
   * action locks every card in `gameIds` (finishing, «Trekk meg»).
   */
  playerId?: string;
};

/**
 * K11-2b (#3042): the gate in front of a web action that locks cards —
 * finishing a round or a cup, withdrawing a player. Once a card is locked, the
 * server refuses the strokes still in this browser's queue, and they are lost.
 * So the page drains the queue when it opens, and the action is held until the
 * queue is read and nothing it locks is waiting, as «Lever scorekort» is
 * (`SubmitForm`).
 *
 * The app's gate (`native/app/src/lib/useQueueGate.ts`) uses the same rules:
 * until a drain has finished after mount, a refused item counts too
 * (`isBlockingItem`), since the refusal may come from a state that is gone
 * now; after that, only what can still reach the server (`isBlockingLock`).
 * The gate sees this browser's queue only, never another device's.
 *
 * `blocked`: the queue is not read yet, or something waits. `syncing`: it is
 * read, and something waits.
 */
export function useQueueLockGate({ gameIds, playerId }: QueueLockScope): {
  blocked: boolean;
  syncing: boolean;
  /** For tests: `unread` until Dexie has answered, then `waiting` or `clear`. */
  state: 'unread' | 'waiting' | 'clear';
} {
  // When the page mounted, and whether a drain has finished since. Read every
  // 1.5 s until it has, like `SubmitForm`.
  const mountedAt = useRef<number | null>(null);
  const [drained, setDrained] = useState(false);
  const holds = (item: QueueItemBase) =>
    (drained ? isBlockingLock(item, gameIds) : isBlockingItem(item, gameIds)) &&
    (playerId === undefined || belongsToPlayer(item, gameIds, playerId));

  // Dexie query deps must be value-stable; key the query on the contents.
  const gameKey = gameIds.join(',');
  const strokes = useLiveQuery(
    () => localDb.syncQueue.filter(holds).count(),
    [gameKey, playerId, drained],
  );
  const teeShots = useLiveQuery(
    () => localDb.teeShotQueue.filter(holds).count(),
    [gameKey, playerId, drained],
  );
  // `undefined` until Dexie has answered, and in the server HTML: a tap before
  // then must not lock a card over a queued stroke (#2219).
  const waiting = strokes === undefined || teeShots === undefined ? undefined : strokes + teeShots;
  const syncing = waiting !== undefined && waiting > 0;

  // Drain when the page opens, and again when the network or the window comes
  // back. Pages outside a round have no sync listener (`SyncBoot`), and a
  // button held by a stroke that cannot leave would wait for a reload.
  useEffect(() => {
    mountedAt.current = Date.now();
    const drain = () => void drainQueue();
    drain();
    window.addEventListener('online', drain);
    window.addEventListener('focus', drain);
    return () => {
      window.removeEventListener('online', drain);
      window.removeEventListener('focus', drain);
    };
  }, []);

  useEffect(() => {
    if (drained) return;
    const interval = setInterval(() => {
      const at = getLastDrainAt();
      if (at != null && mountedAt.current != null && at >= mountedAt.current) setDrained(true);
    }, 1500);
    return () => clearInterval(interval);
  }, [drained]);

  return {
    blocked: waiting === undefined || syncing,
    syncing,
    state: waiting === undefined ? 'unread' : syncing ? 'waiting' : 'clear',
  };
}

/** `SubmitButton` behind `useQueueLockGate`, with «Lagrer slag …» while it waits. */
export function QueueGatedSubmitButton({
  gameIds,
  playerId,
  disabled,
  children,
  ...props
}: ComponentProps<typeof SubmitButton> & QueueLockScope) {
  const t = useTranslations('game.submit');
  const { blocked, syncing, state } = useQueueLockGate({ gameIds, playerId });
  return (
    <SubmitButton {...props} disabled={disabled || blocked} data-queue-gate={state}>
      {syncing ? t('syncingPending') : children}
    </SubmitButton>
  );
}
