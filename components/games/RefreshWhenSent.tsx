'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useQueueLockGate } from '@/components/sync/QueueGatedSubmitButton';

/**
 * Reads the page again when the strokes this browser held for the round have been sent.
 * The button that waits for them opens by itself, and the page must not still say what
 * was true before they arrived.
 */
export function RefreshWhenSent({ gameId }: { gameId: string }) {
  const router = useRouter();
  const { state } = useQueueLockGate({ gameIds: [gameId] });
  const hasWaited = useRef(false);
  useEffect(() => {
    if (state === 'waiting') hasWaited.current = true;
    if (state !== 'clear' || !hasWaited.current) return;
    hasWaited.current = false;
    router.refresh();
  }, [state, router]);
  return null;
}
