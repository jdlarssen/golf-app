'use client';

import { Analytics } from '@vercel/analytics/next';

/**
 * Vercel's page statistics without what stands after `#` in the address. The
 * script reports the whole address, and on the scoring link's page (#3174) that
 * part is the key to a group's card. It must never leave the browser.
 */
export function withoutHash<T extends { url: string }>(event: T): T {
  return { ...event, url: event.url.split('#')[0]! };
}

export function PageAnalytics() {
  return <Analytics beforeSend={withoutHash} />;
}
