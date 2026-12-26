'use client';

import { Fragment, useLayoutEffect, useState, type ReactNode } from 'react';

/**
 * A page the player leaves is hidden, not removed (`cacheComponents`), and keeps
 * its state. Here the content is made anew instead: work that is still going on
 * loses its refs for good, and nobody comes back to a stuck button or an old question.
 */
export function NewOnReturn({ children }: { children: ReactNode }) {
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => () => setVisit((n) => n + 1), []);
  return <Fragment key={visit}>{children}</Fragment>;
}
