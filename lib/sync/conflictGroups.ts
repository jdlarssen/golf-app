import type { ConflictRecord } from './db';

/** Why the number typed on this device is not on the card. */
export type ConflictReason = 'team-delivered' | 'locked' | 'replaced';

export interface ConflictGroup {
  gameId: string;
  reason: ConflictReason;
  /** Ascending, each hole once. */
  holes: number[];
  /** Ascending by hole. */
  records: ConflictRecord[];
  /** The records to delete when the notice is dismissed. */
  ids: string[];
}

function reasonOf({ teamDelivered, locked }: ConflictRecord): ConflictReason {
  if (teamDelivered) return 'team-delivered';
  return locked ? 'locked' : 'replaced';
}

/**
 * One notice per reason. Shared by the web and app banners. From another round than
 * `gameId` (null: no round on screen) only the strokes the card did not take: the
 * player entered them, and they are gone.
 */
export function groupConflicts(conflicts: readonly ConflictRecord[], gameId: string | null): ConflictGroup[] {
  const groups = new Map<string, ConflictRecord[]>();
  for (const conflict of conflicts) {
    const reason = reasonOf(conflict);
    if (conflict.gameId !== gameId && reason === 'replaced') continue;
    const key = `${conflict.gameId}:${reason}`;
    groups.set(key, [...(groups.get(key) ?? []), conflict]);
  }
  return [...groups.values()].map((unsorted) => {
    const records = unsorted.sort((a, b) => a.holeNumber - b.holeNumber);
    return {
      gameId: records[0]!.gameId,
      reason: reasonOf(records[0]!),
      holes: [...new Set(records.map((r) => r.holeNumber))],
      records,
      ids: records.map((r) => r.id),
    };
  });
}

/**
 * Strokes a card did not take, with the notice unread. The typed number is only
 * on this phone, so «Logg ut» counts them with the queue. The id is the hole's
 * (`scoreKey`), as in the queue.
 */
export function unreadLostIds(conflicts: readonly ConflictRecord[]): string[] {
  return conflicts.filter((conflict) => reasonOf(conflict) !== 'replaced').map((conflict) => conflict.id);
}

/** #1368: a record from before the field has no `forOwnScore`, and those were always own scores. */
export function isOwnRecord({ forOwnScore }: ConflictRecord): boolean {
  return forOwnScore !== false;
}

/** The strokes a locked card did not take, one entry per card: the mates', then the reader's own. */
export function lostCards(records: readonly ConflictRecord[]): { userId: string; own: boolean; records: ConflictRecord[] }[] {
  const cards = new Map<string, ConflictRecord[]>();
  for (const record of records) cards.set(record.userId, [...(cards.get(record.userId) ?? []), record]);
  return [...cards]
    .map(([userId, own]) => ({ userId, own: isOwnRecord(own[0]!), records: own }))
    .sort((a, b) => Number(a.own) - Number(b.own));
}
