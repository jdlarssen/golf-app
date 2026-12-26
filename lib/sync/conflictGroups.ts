import type { ConflictRecord } from './db';

/** Why the server's number replaced the one on this device. */
export type ConflictReason = 'team-delivered' | 'marker' | 'own';

export interface ConflictGroup {
  gameId: string;
  reason: ConflictReason;
  /** Ascending, each hole once. */
  holes: number[];
  /** The records to delete when the notice is dismissed. */
  ids: string[];
}

function reasonOf({ teamDelivered, forOwnScore }: ConflictRecord): ConflictReason {
  if (teamDelivered) return 'team-delivered';
  // #1368: a record from before the field has no `forOwnScore`, and those were
  // always own-score conflicts.
  return forOwnScore === false ? 'marker' : 'own';
}

/**
 * One notice per reason, naming the holes. Shared by the web and app banners.
 * From another round than `gameId` (null: no round on screen) only the strokes
 * that came after the team delivered: the player entered them, and they are gone.
 */
export function groupConflicts(conflicts: readonly ConflictRecord[], gameId: string | null): ConflictGroup[] {
  const groups = new Map<string, ConflictGroup>();
  for (const conflict of conflicts) {
    const reason = reasonOf(conflict);
    if (conflict.gameId !== gameId && reason !== 'team-delivered') continue;
    const key = `${conflict.gameId}:${reason}`;
    const group = groups.get(key) ?? { gameId: conflict.gameId, reason, holes: [], ids: [] };
    groups.set(key, group);
    group.ids.push(conflict.id);
    if (!group.holes.includes(conflict.holeNumber)) group.holes.push(conflict.holeNumber);
  }
  for (const group of groups.values()) group.holes.sort((a, b) => a - b);
  return [...groups.values()];
}
