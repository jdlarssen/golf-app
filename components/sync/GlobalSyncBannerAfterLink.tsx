'use client';

import { usePartAfterLink } from '@/hooks/usePartAfterLink';

// On demand, as in `BottomNavAfterLink`. `SyncBanner` is fetched here too: the
// banner loads it with `next/dynamic`, which throws when that fetch fails.
const load = async () => {
  const [{ GlobalSyncBanner }] = await Promise.all([
    import('@/components/sync/GlobalSyncBanner'),
    import('@/components/sync/SyncBanner'),
  ]);
  return GlobalSyncBanner;
};

/** The sync banner when the page was loaded without a user (#3192). */
export function GlobalSyncBannerAfterLink() {
  const found = usePartAfterLink(load);
  // A new user gets a new banner: its guard of whose strokes these are runs again.
  return found && <found.Part key={found.userId} />;
}
