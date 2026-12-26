'use client';

import { Fragment, useLayoutEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

/**
 * A page the player leaves is hidden, not removed (`cacheComponents`), and keeps
 * its state. Here the content is made anew instead: work that is still going on
 * loses its refs for good, and nobody comes back to a stuck button or an old question.
 * The same goes for a page the browser froze and shows again (bfcache).
 */
export function NewOnReturn({ children }: { children: ReactNode }) {
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => {
    const again = () => setVisit((n) => n + 1);
    // At once: work that was frozen with the page goes on right after this.
    const onShow = (event: PageTransitionEvent) => event.persisted && flushSync(again);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('pageshow', onShow);
      again();
    };
  }, []);
  return <Fragment key={visit}>{children}</Fragment>;
}
