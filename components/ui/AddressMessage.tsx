'use client';

import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';

const Refused = createContext({ refused: false, report: () => {} });

/** One page with a form and a message from the address. A new address mounts it again. */
export function AddressMessageScope({ children }: { children: ReactNode }) {
  const [refused, setRefused] = useState(false);
  const value = useMemo(() => ({ refused, report: () => setRefused(true) }), [refused]);
  return <Refused value={value}>{children}</Refused>;
}

/**
 * What an earlier save left in the address (`?status=updated`, `?error=…`). It is gone once the
 * form on the page has been refused: then only the refusal is true.
 */
export function AddressMessage({ children }: { children: ReactNode }) {
  return useContext(Refused).refused ? null : children;
}

/** The form's side: `error` is the code of its latest refusal, or ''. */
export function useReportRefusal(error: string) {
  const { report } = useContext(Refused);
  useLayoutEffect(() => {
    if (error) report();
  }, [error, report]);
}
