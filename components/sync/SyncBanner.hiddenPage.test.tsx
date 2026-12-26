import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Activity, useEffect, useState } from 'react';

// Next keeps the last pages hidden (<Activity>): their state lives on, and their
// effects stop. Dexie's hook is an effect too, so the double here is one: it reads
// again when the page is shown, and hears nothing while it is hidden.
const store = vi.hoisted(() => ({
  queue: [] as unknown[],
  conflicts: [] as unknown[],
  listeners: new Set<() => void>(),
}));
vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: (query: () => Promise<unknown>, deps: unknown[]) => {
    const [value, setValue] = useState<unknown>();
    useEffect(() => {
      const read = () => void query().then(setValue);
      read();
      store.listeners.add(read);
      return () => {
        store.listeners.delete(read);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- same contract as Dexie's hook: the caller's deps
    }, deps);
    return value;
  },
}));
vi.mock('@/lib/sync/db', () => ({
  localDb: {
    syncQueue: { toArray: async () => store.queue },
    teeShotQueue: { toArray: async () => [] },
    scores: { bulkGet: async () => [] },
    conflicts: { toArray: async () => store.conflicts },
  },
}));
vi.mock('@/lib/sync/currentUser', () => ({ signedInUserId: async () => 'me' }));
vi.mock('@/lib/sync/syncWorker', () => ({ drainQueue: vi.fn(), discardUnsent: vi.fn(async () => false) }));

import { SyncBanner } from './SyncBanner';

const change = (next: Partial<Pick<typeof store, 'queue' | 'conflicts'>>) =>
  act(async () => {
    Object.assign(store, next);
    for (const read of store.listeners) read();
  });

const page = (mode: 'visible' | 'hidden') => (
  <Activity mode={mode}>
    <SyncBanner gameId="g1" viewerId="me" people={[{ userId: 'ola', name: 'Ola', locked: false }]} />
  </Activity>
);
const lost = (holeNumber: number) => ({
  id: `g1:ola:${holeNumber}`, gameId: 'g1', userId: 'ola', holeNumber, localStrokes: 6, serverStrokes: 4,
  resolvedAt: '2026-12-26T10:00:00.000Z', forOwnScore: false, locked: 'closed',
});
const gaveUp = (hole: number) => ({
  id: `g1:me:${hole}`, scoreId: `g1:me:${hole}`, attemptCount: 5, lastError: 'violates check constraint',
  createdAt: '2026-12-26T10:00:00.000Z', abandonedAt: '2026-12-26T10:01:00.000Z',
});

beforeEach(() => {
  Object.assign(store, { queue: [], conflicts: [] });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

describe('SyncBanner on a page the player leaves and comes back to', () => {
  it('a notice removed meanwhile is gone, and a new one shows', async () => {
    store.conflicts = [lost(5)];
    const { rerender } = render(page('visible'));
    expect(await screen.findByText(/^Hull 5:/)).toBeVisible();

    rerender(page('hidden'));
    await change({ conflicts: [lost(6)] });
    rerender(page('visible'));
    expect(await screen.findByText(/^Hull 6:/)).toBeVisible();
    expect(screen.queryByText(/^Hull 5:/)).toBeNull();
  });

  it('«Prøv igjen når du har nett» belongs to the try, not to the next notice', async () => {
    store.queue = [gaveUp(5)];
    const { rerender } = render(page('visible'));
    fireEvent.click(await screen.findByTestId('quarantine-dismiss'));
    expect(await screen.findByTestId('quarantine-dismiss-failed')).toBeVisible();

    rerender(page('hidden'));
    rerender(page('visible'));
    await waitFor(() => expect(screen.queryByTestId('quarantine-dismiss-failed')).toBeNull());
    expect(screen.getByTestId('quarantine-banner')).toBeVisible();
  });

  it('the same on a page that stays: another hole gets a notice without the old answer', async () => {
    store.queue = [gaveUp(5)];
    render(page('visible'));
    fireEvent.click(await screen.findByTestId('quarantine-dismiss'));
    await screen.findByTestId('quarantine-dismiss-failed');
    await change({ queue: [gaveUp(7)] });
    await waitFor(() => expect(screen.queryByTestId('quarantine-dismiss-failed')).toBeNull());
  });
});
