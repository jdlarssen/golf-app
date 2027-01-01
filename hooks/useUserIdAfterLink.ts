'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePathname } from '@/i18n/navigation';
import { hasSessionCookie } from '@/lib/auth/sessionCookie';
import { currentDeviceUserId } from '@/lib/sync/currentUser';

/**
 * Who is logged in, for the parts of the root layout that the server left out
 * (#3192). proxy.ts gives an open page (`/signup`, `/baner` …) no user id, so its
 * layout comes without the menu, and Next keeps that layout on the way into
 * Tørny. On another address than the one the page was loaded on, the browser's
 * own login answers instead.
 *
 * - No list of open pages: the server's missing id and the new address say it.
 * - No login cookie: nothing is asked.
 * - Not `router.refresh()`: when that fetch fails, Next loads the whole page
 *   again, and without network the player loses it. `getSession` reads locally.
 * - The id only draws the menu and counts unread. The access is the database's.
 *
 * The callers share one answer, asked for once per address. A read that gives
 * nothing (an old login, no network) leaves what is there; a cookie that is gone
 * takes it away.
 */
let userId: string | null = null;
let askedOn: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null) {
  if (next === userId) return;
  userId = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    // The server has the user again: the next open page starts over.
    if (listeners.size === 0) {
      userId = null;
      askedOn = null;
    }
  };
}

async function ask(pathname: string) {
  if (askedOn === pathname) return;
  askedOn = pathname;
  if (!hasSessionCookie()) return set(null);
  const found = await currentDeviceUserId();
  // The cookie is read again: the login may have ended while we asked.
  if (found && askedOn === pathname && hasSessionCookie()) set(found);
}

export function useUserIdAfterLink(): string | null {
  const pathname = usePathname();
  const [loadedOn] = useState(pathname);
  const [moved, setMoved] = useState(false);
  if (!moved && pathname !== loadedOn) setMoved(true);
  const found = useSyncExternalStore(subscribe, () => userId, () => null);

  useEffect(() => {
    if (moved) void ask(pathname);
  }, [moved, pathname]);

  return moved ? found : null;
}
