import { useEffect, useEffectEvent, useRef } from 'react';

/**
 * Calls `onReturn` when the page is shown again after being hidden, never on
 * the first showing. Next keeps a page you left in memory (React `<Activity>`):
 * its effects are cleaned up while its state and refs live on, and nothing
 * that happened meanwhile reaches it. The back button shows that old page.
 *
 * In development React runs every effect twice, so it also fires on mount there.
 */
export function useOnReturn(onReturn: () => void): void {
  const shownBefore = useRef(false);
  const fire = useEffectEvent(onReturn);
  useEffect(() => {
    if (shownBefore.current) fire();
    shownBefore.current = true;
  }, []);
}
