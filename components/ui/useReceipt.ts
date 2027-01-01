import { useState, type ReactNode } from 'react';

/**
 * The receipt to show beside a form that can be refused. The one that stood
 * there when the form was refused leaves. One that comes later («Avslå», «Send
 * på nytt», a friend request answered) shows, though the refusal still stands in
 * the form.
 *
 * `receipt` comes from the server page: it is a new object each time the server
 * draws the page, and the same one when only the form answers. That tells an old
 * receipt from a new one, also when the words are the same.
 */
export function useReceipt(refused: object | null, receipt: ReactNode): ReactNode {
  const [last, setLast] = useState<{ refused: object | null; receipt: ReactNode }>({
    refused,
    receipt: null,
  });
  if (last.refused !== refused) setLast({ refused, receipt });
  return refused && last.receipt === receipt ? null : receipt;
}
