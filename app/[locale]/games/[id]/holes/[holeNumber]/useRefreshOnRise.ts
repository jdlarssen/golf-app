'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from '@/i18n/navigation';

/**
 * The sync learned something the page does not know: a card on the team is in.
 * Refresh when the value rises, so the delivery state the server rendered (and
 * so what is locked) is fresh. What was there before the page opened does not
 * count. `undefined`: not read yet.
 */
export function useRefreshOnRise(value: number | string | undefined) {
  const router = useRouter();
  const seen = useRef<number | string | undefined>(undefined);
  useEffect(() => {
    if (value === undefined) return;
    if (seen.current !== undefined && value > seen.current) router.refresh();
    seen.current = value;
  }, [value, router]);
}
