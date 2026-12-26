'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from '@/i18n/navigation';

/**
 * When the sync gives up a write (refused, or out of retries), the server
 * usually knows something the page does not: a card on the team is in, or a
 * player in Byttelag has withdrawn (#3209). Refresh, so what the server rendered
 * is fresh too. Only a rise counts: writes given up before the page opened do
 * not refresh. `undefined` means «not known yet» or «does not matter here».
 */
export function useRefreshWhenSyncGivesUp(givenUp: number | undefined) {
  const router = useRouter();
  const seen = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (givenUp === undefined) return;
    if (seen.current !== undefined && givenUp > seen.current) router.refresh();
    seen.current = givenUp;
  }, [givenUp, router]);
}
