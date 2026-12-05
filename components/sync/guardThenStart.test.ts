import { describe, it, expect, vi } from 'vitest';

/**
 * Type A (K11-2b, #3042): a round page mounts both `SyncBoot` and a queue gate,
 * and both start the engine. Callers at the same time share one run, so the
 * owner guard runs (and wipes) once; a later call runs it again.
 */
const { guardMock, startSyncListener } = vi.hoisted(() => ({
  guardMock: vi.fn<() => Promise<void>>(),
  startSyncListener: vi.fn(),
}));
vi.mock('@/lib/sync/localDataCleanup', () => ({
  ensureLocalDataOwnerBrowser: guardMock,
  OwnerWipeFailedError: class extends Error {},
}));
vi.mock('@/lib/sync/syncWorker', () => ({ startSyncListener }));

import { guardThenStart } from './guardThenStart';

describe('guardThenStart', () => {
  it('shares one run between callers at the same time', async () => {
    let release: () => void = () => {};
    guardMock.mockImplementation(() => new Promise<void>((resolve) => (release = resolve)));
    const first = guardThenStart();
    await vi.waitFor(() => expect(guardMock).toHaveBeenCalledTimes(1));
    const second = guardThenStart();
    expect(second).toBe(first);
    release();
    expect(await second).toBe(true);
    expect(guardMock).toHaveBeenCalledTimes(1);

    // The run is over: the next call (SyncBoot's «Prøv igjen») runs it again.
    guardMock.mockResolvedValue(undefined);
    await guardThenStart();
    expect(guardMock).toHaveBeenCalledTimes(2);
  });
});
