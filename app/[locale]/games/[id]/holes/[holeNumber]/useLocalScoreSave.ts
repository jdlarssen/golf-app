'use client';

// One way into the local database for every tap on the hole, as the app's
// `saveLocally` (#2228): when the browser cannot store (full disk, blocked
// storage), the page says so instead of losing the tap in silence.

import { useState } from 'react';
import { writeScore } from '@/lib/sync/writeScore';
import { drainQueue } from '@/lib/sync/syncWorker';

export type LocalSaveAction = 'strokes' | 'putts' | 'clear';

/** The last tap that was not stored. `id` is new for each, so it is announced again. */
export type LocalSaveFailure = { action: LocalSaveAction; id: number } | null;

type Fields = Pick<Parameters<typeof writeScore>[0], 'strokes' | 'strokesFrom' | 'putts'>;

export function useLocalScoreSave({
  gameId,
  holeNumber,
  enteredBy,
  onSaved,
}: {
  gameId: string;
  holeNumber: number;
  enteredBy: string;
  onSaved: () => void;
}) {
  const [failure, setFailure] = useState<LocalSaveFailure>(null);

  /** Never rejects: answers whether the browser stored it. */
  async function save(userId: string, fields: Fields, action: LocalSaveAction): Promise<boolean> {
    try {
      await writeScore({ gameId, userId, holeNumber, ...fields, enteredBy });
    } catch (err) {
      console.error('[HoleClient] local save failed', err);
      setFailure((prev) => ({ action, id: (prev?.id ?? 0) + 1 }));
      return false;
    }
    setFailure(null);
    onSaved();
    void drainQueue();
    return true;
  }

  return { save, failure };
}
