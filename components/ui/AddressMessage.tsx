'use client';

import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';

const Refused = createContext({ refused: false, setRefused: (_refused: boolean) => {} });

/** One page with a form and a message from the address. */
export function AddressMessageScope({ children }: { children: ReactNode }) {
  const [refused, setRefused] = useState(false);
  const value = useMemo(() => ({ refused, setRefused }), [refused]);
  return <Refused value={value}>{children}</Refused>;
}

/**
 * What an earlier save left in the address (`?status=updated`, `?error=…`). It is not said
 * while the form on the page says a refusal: that one is the latest.
 */
export function AddressMessage({ children }: { children: ReactNode }) {
  return useContext(Refused).refused ? null : children;
}

/**
 * The form's side: `error` is the code of the refusal it shows, or ''. A save that goes through
 * gives the page a new form, and the receipt in the address is said.
 */
export function useReportRefusal(error: string) {
  const { setRefused } = useContext(Refused);
  useLayoutEffect(() => {
    if (!error) return;
    setRefused(true);
    return () => setRefused(false);
  }, [error, setRefused]);
}
