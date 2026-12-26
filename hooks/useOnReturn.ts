import { useEffect, useEffectEvent, useRef } from 'react';
import { useRouter } from 'next/navigation';

/** Every listener that has been shown, per visit to a page. */
const shown = new Set<string>();

/**
 * Calls `onReturn` when the page is shown again with old data, never on the
 * first showing. The back button shows a page as it was when you left it, and
 * nothing that happened meanwhile reaches it. Next keeps three pages alive, the
 * one you see and two hidden (React `<Activity>`). Older ones mount again, still
 * with old data, so what a component remembers itself is not enough.
 * `bfcacheId` is the same when you go back to a visit, and new after a link.
 *
 * A link brings fresh data from the server and needs no call. Pass
 * `alsoAfterLink` when the component keeps state that ignores new props.
 *
 * `name` tells the listeners on one page apart. Never put a listener that
 * refreshes the route under a `key` that changes per render: it would mount
 * again, fire again and never stop. In development React runs every effect
 * twice, so there it also fires on the first showing.
 */
export function useOnReturn(
  name: string,
  onReturn: () => void,
  { alsoAfterLink = false }: { alsoAfterLink?: boolean } = {},
): void {
  const { bfcacheId } = useRouter();
  const shownBefore = useRef(false);
  const fire = useEffectEvent(onReturn);
  useEffect(() => {
    const visit = `${name}:${bfcacheId}`;
    if (shown.has(visit) || (alsoAfterLink && shownBefore.current)) fire();
    shown.add(visit);
    shownBefore.current = true;
  }, [name, bfcacheId, alsoAfterLink]);
}
