'use client';

import type { ErrorInfo } from 'next/error';
import { useEffect } from 'react';
import { ErrorScreen } from '@/components/ui/ErrorScreen';
import { SPECTATE_POLL_INTERVAL_MS } from '../useSpectatePolling';

/**
 * Error boundary for the big screen (#2275). Nobody stands at the TV and the
 * pointer is hidden, so a passing Supabase error must not leave it on the
 * error screen: it retries by itself every 20 seconds for as long as the
 * boundary stands, and at once when the network comes back.
 *
 * A failed retry does not mount the boundary again — Next renders the same
 * instance with a new `error` — so the retry is an interval, not a one-shot
 * timeout, and keeps trying however many times in a row it fails.
 */
export default function SpectateTvError({ error, retry }: ErrorInfo) {
  useEffect(() => {
    const id = setInterval(() => {
      if (navigator.onLine === false) return;
      retry();
    }, SPECTATE_POLL_INTERVAL_MS);
    window.addEventListener('online', retry);
    return () => {
      clearInterval(id);
      window.removeEventListener('online', retry);
    };
  }, [retry]);

  return (
    <ErrorScreen
      error={error}
      retry={retry}
      back={{ href: '/', labelKey: 'toHome' }}
      context="spectate-tv-error-boundary"
    />
  );
}
