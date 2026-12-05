import { liveQuery, type Subscription } from 'dexie';
import { localDb, type QueueItemBase } from '@/lib/sync/db';
import { belongsToPlayer, isBlockingItem, isBlockingLock } from '@/lib/sync/queueScope';
import { drainQueue, getLastDrainAt } from '@/lib/sync/syncWorker';
import { guardThenStart } from './guardThenStart';

/**
 * K11-2b (#3042): one store per page for every gate in front of an action
 * that locks cards. However many gates a page draws (one per player row on
 * /spillere), it starts the engine once, keeps one live query on the two
 * queues, and drains once. Each gate only applies `countHeld` to the snapshot.
 *
 * The engine is `guardThenStart`, as on every round page (`SyncBoot`): the
 * owner guard first (#1404, #1959), then `startSyncListener` (online, focus
 * and a 30 s retry), so a button held by a stroke opens by itself when the
 * stroke gets through, also on pages outside a round.
 */

/** Which games' cards the action locks; `playerId` when it locks one player's card only. */
export type QueueLockScope = {
  gameIds: readonly string[];
  playerId?: string;
};

export type QueueLockItems = {
  strokes: readonly QueueItemBase[];
  teeShots: readonly QueueItemBase[];
  /** A drain has finished since the page opened: a refusal no longer counts. */
  drained: boolean;
};

export type QueueLockSnapshot = { read: false } | ({ read: true } & QueueLockItems);

const UNREAD: QueueLockSnapshot = { read: false };
const NONE: readonly QueueItemBase[] = [];
const DRAIN_POLL_MS = 1500;

let gates = 0;
let snapshot: QueueLockSnapshot = UNREAD;
let openedAt: number | null = null;
let drained = false;
let query: Subscription | null = null;
// Which start the open belongs to: a page left before the open answered must
// not subscribe for the next one.
let run = 0;
let drainPoll: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

/**
 * Opens the queue's database first. Without IndexedDB, Dexie's live query
 * never answers (it returns early), and a database that will not open (blocked,
 * as in some private windows) reads as `DatabaseClosedError`, which the live
 * query hides. Either way no stroke can be queued or sent: `false` means no
 * queue, and nothing waits. A read error after a good open holds instead.
 */
async function canOpen(): Promise<boolean> {
  try {
    await localDb.open();
    return true;
  } catch (err: unknown) {
    console.error('[queueLockStore] queue database will not open', err);
    return false;
  }
}

function publish(next: QueueLockSnapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function start() {
  openedAt = Date.now();
  drained = false;
  const thisRun = ++run;
  void canOpen().then((open) => {
    if (thisRun !== run) return;
    if (!open) {
      publish({ read: true, strokes: NONE, teeShots: NONE, drained });
      return;
    }
    query = liveQuery(() =>
      Promise.all([localDb.syncQueue.toArray(), localDb.teeShotQueue.toArray()]),
    ).subscribe({
      next: ([strokes, teeShots]) => publish({ read: true, strokes, teeShots, drained }),
      // The database is open, so the queue is there: a failed read keeps the
      // snapshot as it was. A page that has not read the queue stays held
      // until it is loaded again.
      error: (err: unknown) => console.error('[queueLockStore] queue read failed', err),
    });
  });
  // The same signal as the app's gate (`drainedSince`): a pass over the queue
  // has finished after the page opened.
  drainPoll = setInterval(() => {
    const at = getLastDrainAt();
    if (at == null || openedAt == null || at < openedAt) return;
    drained = true;
    if (drainPoll) clearInterval(drainPoll);
    drainPoll = null;
    if (snapshot.read) publish({ ...snapshot, drained });
  }, DRAIN_POLL_MS);
  // The engine drains on its first start only; drain now too, after the guard.
  void guardThenStart().then((started) => {
    if (started && gates > 0) void drainQueue();
  });
}

function stop() {
  run += 1;
  query?.unsubscribe();
  query = null;
  if (drainPoll) clearInterval(drainPoll);
  drainPoll = null;
  openedAt = null;
  drained = false;
  snapshot = UNREAD;
}

/** For `useSyncExternalStore`: the first gate on a page starts the store, the last one stops it. */
export function subscribeQueueLock(listener: () => void): () => void {
  listeners.add(listener);
  gates += 1;
  if (gates === 1) start();
  return () => {
    listeners.delete(listener);
    gates -= 1;
    if (gates === 0) stop();
  };
}

export function getQueueLockSnapshot(): QueueLockSnapshot {
  return snapshot;
}

/** The server HTML: the queue is not read, so every gate holds. */
export function getServerQueueLockSnapshot(): QueueLockSnapshot {
  return UNREAD;
}

/**
 * How many queued items hold an action with `scope`, by the app gate's rules
 * (`native/app/src/lib/useQueueGate.ts`): until a drain has finished, a
 * refusal counts too (`isBlockingItem`); after that, only what can still reach
 * the server (`isBlockingLock`). `belongsToPlayer` narrows to one player.
 */
export function countHeld(items: QueueLockItems, { gameIds, playerId }: QueueLockScope): number {
  const holds = (item: QueueItemBase) =>
    (items.drained ? isBlockingLock(item, gameIds) : isBlockingItem(item, gameIds)) &&
    (playerId === undefined || belongsToPlayer(item, gameIds, playerId));
  return items.strokes.filter(holds).length + items.teeShots.filter(holds).length;
}

/**
 * Reads the queue once more, right before the call (the app's `confirmClear`):
 * a stroke written in another tab, or between Dexie's notice and the next
 * render, must not be locked out. A database that will not open: no queue.
 * A read error after a good open gives `null`, and the call is not made, as
 * the app's `confirmClear` refuses.
 */
export async function readQueueNow(): Promise<QueueLockItems | null> {
  if (!(await canOpen())) return { strokes: NONE, teeShots: NONE, drained };
  try {
    const [strokes, teeShots] = await Promise.all([
      localDb.syncQueue.toArray(),
      localDb.teeShotQueue.toArray(),
    ]);
    return { strokes, teeShots, drained };
  } catch (err: unknown) {
    console.error('[queueLockStore] queue read failed', err);
    return null;
  }
}
