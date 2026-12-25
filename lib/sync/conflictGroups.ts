import type { ConflictRecord } from './db';

/** Why the server's number replaced the one on this device. */
export type ConflictReason = 'team-delivered' | 'marker' | 'own';

export interface ConflictGroup {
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

/** One notice per reason, naming the holes. Shared by the web and app banners. */
export function groupConflicts(conflicts: readonly ConflictRecord[]): ConflictGroup[] {
  const groups = new Map<ConflictReason, ConflictGroup>();
  for (const conflict of conflicts) {
    const reason = reasonOf(conflict);
    const group = groups.get(reason) ?? { reason, holes: [], ids: [] };
    groups.set(reason, group);
    group.ids.push(conflict.id);
    if (!group.holes.includes(conflict.holeNumber)) group.holes.push(conflict.holeNumber);
  }
  for (const group of groups.values()) group.holes.sort((a, b) => a - b);
  return [...groups.values()];
}
