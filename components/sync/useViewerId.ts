'use client';

import { useEffect, useState } from 'react';
import { signedInUserId } from '@/lib/sync/currentUser';

/**
 * Who is signed in on this phone, for the notices about refused strokes.
 * Asked again when `queue` changes: a session lost since gets the same refusal.
 * While the phone cannot tell (`signedInUserId`), the last known id stands;
 * `known` is the one the server served the page to.
 */
export function useViewerId(queue: unknown, known: string | null): string | null {
  const [viewerId, setViewerId] = useState(known);
  useEffect(() => {
    let gone = false;
    void signedInUserId().then((id) => {
      if (!gone && id !== undefined) setViewerId(id);
    });
    return () => {
      gone = true;
    };
  }, [queue]);
  return viewerId;
}
