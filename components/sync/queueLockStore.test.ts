import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Boundaries: Dexie's live query, the sync worker, and the engine start
// (owner guard + listener). The rules in `lib/sync/queueScope.ts` stay real.
const live = vi.hoisted(() => ({
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
}));
vi.mock('dexie', async (importOriginal) => ({
  ...(await importOriginal<typeof import('dexie')>()),
  liveQuery: () => ({ subscribe: live.subscribe }),
}));
vi.mock('@/lib/sync/db', () => ({
  localDb: { syncQueue: { toArray: vi.fn() }, teeShotQueue: { toArray: vi.fn() } },
}));
vi.mock('@/lib/sync/syncWorker', () => ({
  drainQueue: vi.fn().mockResolvedValue(undefined),
  getLastDrainAt: vi.fn(() => null),
}));
vi.mock('./guardThenStart', () => ({ guardThenStart: vi.fn() }));

import { REFUSED_WRITE_ERROR } from '@/lib/sync/classifyError';
import { localDb, type SyncQueueItem } from '@/lib/sync/db';
import { drainQueue, getLastDrainAt } from '@/lib/sync/syncWorker';
import { guardThenStart } from './guardThenStart';
import {
  countHeld,
  getQueueLockSnapshot,
  readQueueNow,
  subscribeQueueLock,
} from './queueLockStore';

/**
 * Type A: the page-wide store behind every gate in front of an action that
 * locks cards (K11-2b, #3042). One engine start and one live query per page,
 * the owner guard before any drain, and no IndexedDB means no queue.
 */

type Observer = { next: (v: unknown) => void; error: (e: unknown) => void };

function stroke(scoreId: string, lastError: string | null = null): SyncQueueItem {
  return {
    id: scoreId,
    scoreId,
    attemptCount: lastError ? 1 : 0,
    lastError,
    createdAt: '2026-12-05T10:00:00.000Z',
    abandonedAt: null,
  };
}

/** The page's snapshot, once the queue is read. */
function readItems() {
  const snapshot = getQueueLockSnapshot();
  if (!snapshot.read) throw new Error('the queue is not read');
  return snapshot;
}

let observer: Observer | null = null;
const off: Array<() => void> = [];

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: Date.parse('2026-12-05T12:00:00Z') });
  observer = null;
  live.subscribe.mockImplementation((o: Observer) => {
    observer = o;
    return { unsubscribe: live.unsubscribe };
  });
  vi.mocked(guardThenStart).mockResolvedValue(true);
  vi.mocked(getLastDrainAt).mockReturnValue(null);
});

afterEach(() => {
  off.splice(0).forEach((unsubscribe) => unsubscribe());
  vi.useRealTimers();
});

describe('queueLockStore', () => {
  it('starts the engine and the live query once for every gate on the page', async () => {
    off.push(subscribeQueueLock(() => {}), subscribeQueueLock(() => {}), subscribeQueueLock(() => {}));
    await vi.waitFor(() => expect(drainQueue).toHaveBeenCalled());
    expect(live.subscribe).toHaveBeenCalledTimes(1);
    expect(guardThenStart).toHaveBeenCalledTimes(1);
    expect(drainQueue).toHaveBeenCalledTimes(1);

    // The last gate gone, the page lets go; the next page starts over.
    off.splice(0).forEach((unsubscribe) => unsubscribe());
    expect(live.unsubscribe).toHaveBeenCalledTimes(1);
    expect(getQueueLockSnapshot()).toEqual({ read: false });
  });

  it('runs the owner guard before any drain, and drains nothing when the switch wipe failed', async () => {
    let release: (started: boolean) => void = () => {};
    vi.mocked(guardThenStart).mockImplementation(
      () => new Promise<boolean>((resolve) => (release = resolve)),
    );
    off.push(subscribeQueueLock(() => {}));
    await Promise.resolve();
    expect(drainQueue).not.toHaveBeenCalled();
    release(false);
    await vi.waitFor(() => expect(guardThenStart).toHaveBeenCalled());
    await Promise.resolve();
    expect(drainQueue).not.toHaveBeenCalled();
  });

  it('reads no IndexedDB as an empty queue, and any other read error as a hold', async () => {
    const noDatabase = Object.assign(new Error('IndexedDB API missing'), { name: 'MissingAPIError' });
    const readFailed = Object.assign(new Error('Database has been closed'), { name: 'DatabaseClosedError' });

    off.push(subscribeQueueLock(() => {}));
    observer!.error(readFailed);
    expect(getQueueLockSnapshot()).toEqual({ read: false });
    observer!.error(noDatabase);
    expect(getQueueLockSnapshot()).toEqual({ read: true, strokes: [], teeShots: [], drained: false });

    // The check before the call: no database lets it through, a failed read stops it.
    vi.mocked(localDb.syncQueue.toArray).mockRejectedValue(noDatabase);
    expect(await readQueueNow()).toEqual({ strokes: [], teeShots: [], drained: false });
    vi.mocked(localDb.syncQueue.toArray).mockRejectedValue(readFailed);
    expect(await readQueueNow()).toBeNull();
  });

  it('counts a refusal until a drain has finished after the page opened', () => {
    off.push(subscribeQueueLock(() => {}));
    observer!.next([[stroke('g1:u2:7', REFUSED_WRITE_ERROR), stroke('g1:u3:7')], []]);
    const scope = { gameIds: ['g1'] };
    expect(countHeld(readItems(), scope)).toBe(2);
    expect(countHeld(readItems(), { gameIds: ['g1'], playerId: 'u3' })).toBe(1);

    vi.mocked(getLastDrainAt).mockReturnValue(Date.now() + 1);
    vi.advanceTimersByTime(1500);
    expect(countHeld(readItems(), scope)).toBe(1);
  });
});
