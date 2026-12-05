import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Mock } from 'vitest';

// Dexie and the sync worker are system boundaries; the rules in
// `lib/sync/queueScope.ts` stay REAL, so the test proves the wiring.
vi.mock('dexie-react-hooks', () => ({ useLiveQuery: vi.fn() }));
vi.mock('@/lib/sync/db', () => ({
  localDb: { syncQueue: { filter: vi.fn() }, teeShotQueue: { filter: vi.fn() } },
}));
vi.mock('@/lib/sync/syncWorker', () => ({
  drainQueue: vi.fn().mockResolvedValue(undefined),
  getLastDrainAt: vi.fn(() => null),
}));

import { act } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { REFUSED_WRITE_ERROR } from '@/lib/sync/classifyError';
import { localDb, type SyncQueueItem, type TeeShotQueueItem } from '@/lib/sync/db';
import { drainQueue, getLastDrainAt } from '@/lib/sync/syncWorker';
import { QueueGatedSubmitButton } from './QueueGatedSubmitButton';

/**
 * Type C render test (one for the component): the button that locks cards
 * (K11-2b, #3042) stays disabled until the queue is read and while an item
 * the action would lock is waiting, and opens otherwise. Which items count is
 * Type A in `lib/sync/queueScope.test.ts`; here the real rules run through the
 * component.
 */

const useLiveQueryMock = useLiveQuery as unknown as Mock;
const filterMock = localDb.syncQueue.filter as unknown as Mock;
const teeShotFilterMock = localDb.teeShotQueue.filter as unknown as Mock;
const getLastDrainAtMock = getLastDrainAt as unknown as Mock;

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

/** Runs the component's real predicate over `items`, as Dexie would. */
function setQueue(strokes: SyncQueueItem[], teeShots: TeeShotQueueItem[] = []) {
  filterMock.mockImplementation((pred: (item: SyncQueueItem) => boolean) => ({
    count: () => strokes.filter(pred).length,
  }));
  teeShotFilterMock.mockImplementation((pred: (item: TeeShotQueueItem) => boolean) => ({
    count: () => teeShots.filter(pred).length,
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  getLastDrainAtMock.mockReturnValue(null);
  useLiveQueryMock.mockImplementation((querier: () => number) => querier());
});

describe('QueueGatedSubmitButton', () => {
  it('waits for the queue, holds for a stroke the action locks, and opens otherwise', () => {
    const button = () => screen.getByTestId('lock');
    const ui = (props: { gameIds: string[]; playerId?: string }) => (
      <form>
        <QueueGatedSubmitButton data-testid="lock" {...props}>
          Avslutt
        </QueueGatedSubmitButton>
      </form>
    );

    // Dexie has not answered yet (first render, and the server HTML).
    useLiveQueryMock.mockImplementation(() => undefined);
    const { rerender } = render(ui({ gameIds: ['g1'] }));
    expect(button()).toBeDisabled();
    expect(button()).toHaveAttribute('data-queue-gate', 'unread');
    expect(drainQueue).toHaveBeenCalledTimes(1);

    // A stroke for this game holds the button; one for another game does not.
    useLiveQueryMock.mockImplementation((querier: () => number) => querier());
    setQueue([stroke('g1:u2:7')]);
    rerender(ui({ gameIds: ['g1'] }));
    expect(button()).toBeDisabled();
    setQueue([stroke('g2:u2:7')]);
    rerender(ui({ gameIds: ['g1'] }));
    expect(button()).toBeEnabled();

    // A tee shot for the game holds it too.
    setQueue([], [teeShot('g1:1:7')]);
    rerender(ui({ gameIds: ['g1'] }));
    expect(button()).toBeDisabled();

    // Withdrawing another player waits only for that player's card.
    setQueue([stroke('g1:u3:7')]);
    rerender(ui({ gameIds: ['g1'], playerId: 'u2' }));
    expect(button()).toBeEnabled();
    setQueue([stroke('g1:u2:7')]);
    rerender(ui({ gameIds: ['g1'], playerId: 'u2' }));
    expect(button()).toBeDisabled();

    // No game to lock (undo): nothing holds it.
    rerender(ui({ gameIds: [] }));
    expect(button()).toBeEnabled();
  });

  it('stops waiting for a refused stroke once a drain has finished after mount', () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-05T12:00:00Z') });
    setQueue([stroke('g1:u2:7', REFUSED_WRITE_ERROR)]);
    render(
      <form>
        <QueueGatedSubmitButton data-testid="lock" gameIds={['g1']}>
          Avslutt
        </QueueGatedSubmitButton>
      </form>,
    );
    // The refusal is from before the page opened: it gets one more try first.
    expect(screen.getByTestId('lock')).toBeDisabled();

    getLastDrainAtMock.mockReturnValue(Date.now() + 1);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByTestId('lock')).toBeEnabled();
  });
});
