'use client';

import { useEffect, useState, useSyncExternalStore, type ComponentType } from 'react';
import { usePathname } from '@/i18n/navigation';
import { hasSessionCookie } from '@/lib/auth/sessionCookie';

/**
 * Who is logged in, for the parts of the root layout that the server left out
 * (#3192). proxy.ts gives an open page (`/signup`, `/baner` …) no user id, so its
 * layout comes without the menu, and Next keeps that layout on the way into
 * Tørny. On another address than the one the page was loaded on, the browser's
 * own login answers instead.
 *
 * - No list of open pages: the server's missing id and the new address say it.
 * - No login cookie: nothing is loaded and nothing is asked.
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
  try {
    const { currentDeviceUserId } = await import('@/lib/sync/currentUser');
    const found = await currentDeviceUserId();
    // The cookie is read again: the login may have ended while we asked.
    if (found && askedOn === pathname && hasSessionCookie()) set(found);
  } catch {
    // The code could not be fetched (no network): the next address asks again.
  }
}

/**
 * The user and the part to draw, or null. `load` fetches the part's code, and must
 * be a constant. It is not `next/dynamic`: that throws when the code cannot be
 * fetched, and the player would get the error page instead of a page without a menu.
 */
export function usePartAfterLink<Props>(
  load: () => Promise<ComponentType<Props>>,
): { userId: string; Part: ComponentType<Props> } | null {
  const pathname = usePathname();
  const [loadedOn] = useState(pathname);
  const [moved, setMoved] = useState(false);
  if (!moved && pathname !== loadedOn) setMoved(true);
  const found = useSyncExternalStore(subscribe, () => userId, () => null);
  const [Part, setPart] = useState<ComponentType<Props> | null>(null);

  useEffect(() => {
    if (moved) void ask(pathname);
  }, [moved, pathname]);

  // `pathname` is a reason of its own: a failed fetch is tried again on the next address.
  useEffect(() => {
    if (found === null || Part !== null) return;
    let gone = false;
    load().then(
      (part) => {
        if (!gone) setPart(() => part);
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [found, Part, load, pathname]);

  return moved && found !== null && Part !== null ? { userId: found, Part } : null;
}
