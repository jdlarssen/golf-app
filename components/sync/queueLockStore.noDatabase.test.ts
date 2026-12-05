import { afterEach, describe, expect, it, vi } from 'vitest';

// REAL Dexie and the real `localDb`: the test environment has no IndexedDB,
// as a browser without it. Only the engine start and the sync worker are
// boundaries here.
vi.mock('@/lib/sync/syncWorker', () => ({
  drainQueue: vi.fn().mockResolvedValue(undefined),
  getLastDrainAt: vi.fn(() => null),
}));
vi.mock('./guardThenStart', () => ({ guardThenStart: vi.fn().mockResolvedValue(true) }));

import { getQueueLockSnapshot, readQueueNow, subscribeQueueLock } from './queueLockStore';

/**
 * Type A (K11-2b, #3042): without IndexedDB, Dexie's live query never answers
 * (`dexie.mjs`, `_doQuery` returns early). The store must not wait for it: no
 * database means no queue, so every gate opens and the check before the call
 * lets the call through.
 */
describe('queueLockStore without IndexedDB', () => {
  const off: Array<() => void> = [];
  afterEach(() => off.splice(0).forEach((unsubscribe) => unsubscribe()));

  it('reads an empty queue for the page and for the check before the call', async () => {
    expect(typeof indexedDB).toBe('undefined');
    off.push(subscribeQueueLock(() => {}));
    await vi.waitFor(() =>
      expect(getQueueLockSnapshot()).toEqual({ read: true, strokes: [], teeShots: [], drained: false }),
    );
    expect(await readQueueNow()).toEqual({ strokes: [], teeShots: [], drained: false });
  });
});
