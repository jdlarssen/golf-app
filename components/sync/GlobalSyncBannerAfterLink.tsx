'use client';

import { useEffect, useState, type ComponentType } from 'react';
import { usePathname } from '@/i18n/navigation';
import { loadGlobalSyncBanner } from '@/components/sync/loadGlobalSyncBanner';
import { useUserIdAfterLink } from '@/hooks/useUserIdAfterLink';

/** The sync banner when the page was loaded without a user (#3192). */
export function GlobalSyncBannerAfterLink() {
  const userId = useUserIdAfterLink();
  const pathname = usePathname();
  const [Banner, setBanner] = useState<ComponentType | null>(null);

  // `pathname` is a reason of its own: a failed fetch is tried again on the next address.
  useEffect(() => {
    if (userId === null || Banner !== null) return;
    let gone = false;
    loadGlobalSyncBanner().then(
      (found) => {
        if (!gone) setBanner(() => found);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [userId, Banner, pathname]);

  // A new user gets a new banner: its guard of whose strokes these are runs again.
  return userId === null || Banner === null ? null : <Banner key={userId} />;
}
