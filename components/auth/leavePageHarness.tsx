import { Activity, startTransition, useState, type ReactNode } from 'react';

/**
 * Test helper: leaves a page the way Next does. The navigation is a transition,
 * and with `cacheComponents` the page is hidden, not removed, so it can come back.
 */
export function LeavablePage({ children }: { children: ReactNode }) {
  const [here, setHere] = useState(true);
  return (
    <>
      <a onClick={() => startTransition(() => setHere((was) => !was))}>{here ? 'Hjem' : 'Tilbake'}</a>
      <Activity mode={here ? 'visible' : 'hidden'}>{children}</Activity>
    </>
  );
}
