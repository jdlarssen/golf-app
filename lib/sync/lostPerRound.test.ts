import { describe, expect, it } from 'vitest';
import type { ConflictRecord, SyncQueueItem } from './db';
import { REFUSED_WRITE_ERROR } from './classifyError';
import { lostPerRound } from './lostPerRound';

const conflict = (gameId: string, holeNumber: number, over: Partial<ConflictRecord>): ConflictRecord => ({
  id: `${gameId}:kari:${holeNumber}`, gameId, userId: 'kari', holeNumber, localStrokes: 6, serverStrokes: 4,
  resolvedAt: '2026-12-26T10:00:00.000Z', forOwnScore: false, ...over,
});
const item = (scoreId: string, lastError: string | null): SyncQueueItem => ({
  id: scoreId, scoreId, attemptCount: 1, lastError, createdAt: '2026-12-26T10:00:00.000Z', abandonedAt: null,
});

describe('lostPerRound', () => {
  it('counts per round what the card did not take and what the server refuses', () => {
    const conflicts = [
      conflict('g1', 5, { locked: 'closed' }),
      conflict('g1', 6, { teamDelivered: true }),
      // Another phone's number: the round itself tells about it.
      conflict('g1', 7, {}),
    ];
    const queue = [item('g2:ola:1', REFUSED_WRITE_ERROR), item('g2:ola:2', null), item('g3:me:1', null)];
    expect(lostPerRound(queue, conflicts, 'me')).toEqual([
      { gameId: 'g1', lost: 2, refused: 0 },
      { gameId: 'g2', lost: 0, refused: 2 },
    ]);
    expect(lostPerRound([], [], 'me')).toEqual([]);
  });
});
