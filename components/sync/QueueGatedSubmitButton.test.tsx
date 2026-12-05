import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

// Boundaries: Dexie's live query and reads, the sync worker, and the engine
// start. The store and the rules in `lib/sync/queueScope.ts` stay REAL, so
// the test proves the wiring.
const live = vi.hoisted(() => ({ next: null as null | ((v: unknown) => void) }));
vi.mock('dexie', async (importOriginal) => ({
  ...(await importOriginal<typeof import('dexie')>()),
  liveQuery: () => ({
    subscribe: (o: { next: (v: unknown) => void }) => {
      live.next = o.next;
      return { unsubscribe: () => {} };
    },
  }),
}));
vi.mock('@/lib/sync/db', () => ({
  localDb: {
    open: vi.fn().mockResolvedValue(undefined),
    syncQueue: { toArray: vi.fn() },
    teeShotQueue: { toArray: vi.fn() },
  },
}));
vi.mock('@/lib/sync/syncWorker', () => ({
  drainQueue: vi.fn().mockResolvedValue(undefined),
  getLastDrainAt: vi.fn(() => null),
}));
vi.mock('./guardThenStart', () => ({ guardThenStart: vi.fn().mockResolvedValue(true) }));

import { localDb, type SyncQueueItem, type TeeShotQueueItem } from '@/lib/sync/db';
import { QueueGatedSubmitButton } from './QueueGatedSubmitButton';

/**
 * Type C render test (one for the component): the button that locks cards
 * (K11-2b, #3042) is disabled until the queue is read and while an item the
 * action locks is waiting, and a tap reads the queue once more before the
 * call. Which items count is Type A in `queueLockStore.test.ts` and
 * `lib/sync/queueScope.test.ts`.
 */

function stroke(scoreId: string): SyncQueueItem {
  return {
    id: scoreId,
    scoreId,
    attemptCount: 0,
    lastError: null,
    createdAt: '2026-12-05T10:00:00.000Z',
    abandonedAt: null,
  };
}

function teeShot(teeShotId: string): TeeShotQueueItem {
  return {
    id: teeShotId,
    teeShotId,
    attemptCount: 0,
    lastError: null,
    createdAt: '2026-12-05T10:00:00.000Z',
    abandonedAt: null,
  };
}

/** What the page's live query sees. */
function showQueue(strokes: SyncQueueItem[], teeShots: TeeShotQueueItem[] = []) {
  act(() => live.next!([strokes, teeShots]));
}

/** What the read right before the call finds. */
function queueAtTap(strokes: SyncQueueItem[]) {
  vi.mocked(localDb.syncQueue.toArray).mockResolvedValue(strokes as never);
  vi.mocked(localDb.teeShotQueue.toArray).mockResolvedValue([] as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  live.next = null;
});

describe('QueueGatedSubmitButton', () => {
  it('holds while the action would lock a queued stroke, and checks the queue again on tap', async () => {
    const action = vi.fn();
    const ui = (props: { gameIds: string[]; playerId?: string }) => (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          action();
        }}
      >
        <QueueGatedSubmitButton data-testid="lock" {...props}>
          Avslutt
        </QueueGatedSubmitButton>
      </form>
    );
    const button = () => screen.getByTestId('lock');

    // Not read yet (first render, and the server HTML).
    const { rerender } = render(ui({ gameIds: ['g1'] }));
    expect(button()).toBeDisabled();
    expect(button()).toHaveAttribute('data-queue-gate', 'unread');

    // A stroke or tee shot for this game holds it; one for another game does not.
    await waitFor(() => expect(live.next).not.toBeNull());
    showQueue([stroke('g1:u2:7')]);
    expect(button()).toBeDisabled();
    showQueue([], [teeShot('g1:1:7')]);
    expect(button()).toBeDisabled();
    showQueue([stroke('g2:u2:7')]);
    expect(button()).toBeEnabled();

    // Withdrawing another player waits only for that player's card.
    showQueue([stroke('g1:u3:7')]);
    rerender(ui({ gameIds: ['g1'], playerId: 'u2' }));
    expect(button()).toBeEnabled();

    // A stroke reaches the queue after the last read: the tap does not lock it.
    queueAtTap([stroke('g1:u2:7')]);
    fireEvent.click(button());
    await waitFor(() => expect(localDb.syncQueue.toArray).toHaveBeenCalled());
    await act(async () => {});
    expect(action).not.toHaveBeenCalled();

    // Nothing waiting at the tap: the call goes through, once.
    queueAtTap([]);
    fireEvent.click(button());
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));

    // The tap cannot read the queue: no call, and the button holds until the
    // page reads the queue again.
    vi.mocked(localDb.syncQueue.toArray).mockRejectedValue(new Error('read failed'));
    fireEvent.click(button());
    await waitFor(() => expect(button()).toHaveAttribute('data-queue-gate', 'unread'));
    expect(button()).toBeDisabled();
    expect(action).toHaveBeenCalledTimes(1);
  });
});
