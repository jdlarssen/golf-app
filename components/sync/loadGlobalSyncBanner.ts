/**
 * The sync banner's code, with Dexie, fetched when it is needed. `SyncBanner` is
 * fetched here too: the banner loads it with `next/dynamic`, which throws when
 * the fetch fails, and the player would get the error page.
 */
export async function loadGlobalSyncBanner() {
  const [{ GlobalSyncBanner }] = await Promise.all([
    import('@/components/sync/GlobalSyncBanner'),
    import('@/components/sync/SyncBanner'),
  ]);
  return GlobalSyncBanner;
}
