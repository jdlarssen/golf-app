import { useMemo, useRef } from 'react';

const DOUBLE_TAP_MS = 300;

/**
 * The second tap of a double tap lands on the page that has just opened, and would change
 * something there that nobody has seen. Call `opened` when a page is shown; while `isNew` is
 * true the page takes no taps.
 */
export function usePageLock(): { opened: () => void; isNew: () => boolean } {
  const openedAt = useRef(0);
  return useMemo(
    () => ({
      opened: () => {
        openedAt.current = Date.now();
      },
      isNew: () => Math.abs(Date.now() - openedAt.current) < DOUBLE_TAP_MS,
    }),
    [],
  );
}
