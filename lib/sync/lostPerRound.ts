import type { ConflictRecord, SyncQueueItem } from './db';
import { groupConflicts } from './conflictGroups';
import { parseRowKey } from './quarantineSummary';
import { refusedItems } from './refusedStrokes';

export interface LostRound {
  gameId: string;
  /** Typed numbers that are gone: the card did not take them, or another phone replaced them. */
  lost: number;
  /** Strokes the server refuses for another player. This phone has the only copy. */
  refused: number;
}

/** What a page outside the rounds tells the player, one entry per round. */
export function lostPerRound(
  queue: readonly SyncQueueItem[],
  conflicts: readonly ConflictRecord[],
  viewerId: string,
): LostRound[] {
  const rounds = new Map<string, LostRound>();
  const add = (gameId: string, kind: 'lost' | 'refused', count: number) => {
    if (count === 0) return;
    const round = rounds.get(gameId) ?? { gameId, lost: 0, refused: 0 };
    rounds.set(gameId, { ...round, [kind]: round[kind] + count });
  };
  for (const group of groupConflicts(conflicts, null)) add(group.gameId, 'lost', group.records.length);
  const games = new Set(queue.map((item) => parseRowKey(item.scoreId)?.gameId ?? ''));
  for (const gameId of games) add(gameId, 'refused', refusedItems(queue, { gameId, viewerId }).length);
  return [...rounds.values()];
}
