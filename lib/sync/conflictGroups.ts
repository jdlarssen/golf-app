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
}

function reasonOf({ teamDelivered, locked }: ConflictRecord): ConflictReason {
  if (teamDelivered) return 'team-delivered';
  return locked ? 'locked' : 'replaced';
}

/** The card did not take the stroke. After `replaced` the card has the number that stands there. */
export function isRefusedByCard(conflict: ConflictRecord): boolean {
  return reasonOf(conflict) !== 'replaced';
}

/** The notice the player saw. A new loss on the hole since then is another one, and unread. */
export function isSameNotice(seen: ConflictRecord, now: ConflictRecord | undefined): boolean {
  return now?.localStrokes === seen.localStrokes && now.resolvedAt === seen.resolvedAt;
}

/** Outside its round, how long a replaced number is told: an update must not list every old round. */
const REPLACED_DAYS = 30;

/** The reason as told outside the rounds, where a replaced number is a lost number too. Null: too old, or no number. */
function reasonOutside(conflict: ConflictRecord): ConflictReason | null {
  const reason = reasonOf(conflict);
  if (reason !== 'replaced') return reason;
  return conflict.localStrokes != null && Date.now() - Date.parse(conflict.resolvedAt) < REPLACED_DAYS * 86_400_000 ? 'locked' : null;
}

/**
 * One notice per reason. Shared by the web and app banners. With no round on screen
 * (`gameId` null) every number that is gone. In another round only the strokes the
 * card did not take.
 */
export function groupConflicts(conflicts: readonly ConflictRecord[], gameId: string | null): ConflictGroup[] {
  const groups = new Map<string, { reason: ConflictReason; unsorted: ConflictRecord[] }>();
  for (const conflict of conflicts) {
    const reason = gameId == null ? reasonOutside(conflict) : reasonOf(conflict);
    if (!reason || (conflict.gameId !== gameId && reason === 'replaced')) continue;
    const key = `${conflict.gameId}:${reason}`;
    groups.set(key, { reason, unsorted: [...(groups.get(key)?.unsorted ?? []), conflict] });
  }
  return [...groups.values()].map(({ reason, unsorted }) => {
    const records = unsorted.sort((a, b) => a.holeNumber - b.holeNumber);
    return {
      gameId: records[0]!.gameId,
      reason,
      holes: [...new Set(records.map((r) => r.holeNumber))],
      records,
    };
  });
}

/**
 * Numbers that are gone, with the notice unread. The typed number is only on this
 * phone, so «Logg ut» counts them with the queue. The id is the hole's (`scoreKey`),
 * as in the queue.
 */
export function unreadLostIds(conflicts: readonly ConflictRecord[]): string[] {
  return conflicts.filter((conflict) => reasonOutside(conflict) != null).map((conflict) => conflict.id);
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
