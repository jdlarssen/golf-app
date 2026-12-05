/**
 * Starts the offline-sync engine (`startSyncListener`) behind the owner guard.
 * Shared by `SyncBoot` (every round page) and the queue gate in front of
 * actions that lock cards (`queueLockStore`, K11-2b #3042), so both start the
 * one engine in the same order.
 *
 * #1404: the owner guard MUST resolve before the engine starts — on a shared
 * device a user switch wipes the previous user's leftovers here, so the
 * bootstrap drain can never push them under the wrong session.
 *
 * Resolves `true` when the engine was allowed to start, `false` when the
 * switch wipe failed (#1959) and the engine stays off.
 */
// A round page mounts both `SyncBoot` and a gate: callers at the same time
// share one run, so the guard does not wipe twice.
let running: Promise<boolean> | null = null;

export function guardThenStart(): Promise<boolean> {
  running ??= run().finally(() => {
    running = null;
  });
  return running;
}

async function run(): Promise<boolean> {
  try {
    const cleanup = await import('@/lib/sync/localDataCleanup');
    try {
      await cleanup.ensureLocalDataOwnerBrowser();
    } catch (err) {
      // #1959: fail-CLOSED only when the switch wipe itself threw — the
      // previous user's queue is still on board, and draining it under this
      // session ends in quarantine. Every other guard failure stays
      // fail-open: the guard is defensive and must not block sync.
      if (err instanceof cleanup.OwnerWipeFailedError) return false;
    }
  } catch {
    // Import failed — nothing to guard with; fall through to the engine.
  }
  try {
    const m = await import('@/lib/sync/syncWorker');
    m.startSyncListener();
  } catch {
    // Silent — sync is progressive enhancement; the queue survives in
    // Dexie and later mounts or manual retry will drain it.
  }
  return true;
}
