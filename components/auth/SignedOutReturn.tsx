'use client';

import { useEffect } from 'react';

const hasSession = () => document.cookie.split(';').some((cookie) => cookie.trim().startsWith('sb-'));

/**
 * The browser may show a page again as it was, on the back button, without
 * asking the server. When the session has ended since, the visitor goes to the
 * login. Only the cookie decides: a player who is logged in, sees the round again
 * without network too. Rendered on signed-in pages only.
 */
export function SignedOutReturn() {
  useEffect(() => {
    const check = () => {
      if (!hasSession()) window.location.replace('/login');
    };
    // From the browser's cache: a new document, loaded by the back button.
    const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (entry?.type === 'back_forward') check();
    // Frozen, and shown again (bfcache).
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) check();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
  return null;
}
