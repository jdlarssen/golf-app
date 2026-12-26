import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConflictRecord, SyncQueueItem } from './db';
import { REFUSED_WRITE_ERROR } from './classifyError';
import { groupConflicts, unreadLostIds } from './conflictGroups';
import { lostPerRound } from './lostPerRound';

const conflict = (gameId: string, holeNumber: number, over: Partial<ConflictRecord>): ConflictRecord => ({
  id: `${gameId}:kari:${holeNumber}`, gameId, userId: 'kari', holeNumber, localStrokes: 6, serverStrokes: 4,
  resolvedAt: '2026-12-26T10:00:00.000Z', forOwnScore: false, ...over,
});
const item = (scoreId: string, lastError: string | null): SyncQueueItem => ({
  id: scoreId, scoreId, attemptCount: 1, lastError, createdAt: '2026-12-26T10:00:00.000Z', abandonedAt: null,
});

beforeEach(() => vi.useFakeTimers({ now: Date.parse('2026-12-26T10:00:00.000Z') }));
afterEach(() => vi.useRealTimers());

describe('lostPerRound', () => {
  it('counts per round what the card did not take and what the server refuses', () => {
    const conflicts = [
      conflict('g1', 5, { locked: 'closed' }),
      conflict('g1', 6, { teamDelivered: true }),
      // Another phone's number is a lost number too.
      conflict('g1', 7, {}),
    ];
    const queue = [item('g2:ola:1', REFUSED_WRITE_ERROR), item('g2:ola:2', null), item('g3:me:1', null)];
    expect(lostPerRound(queue, conflicts, 'me')).toEqual([
      { gameId: 'g1', lost: 3, refused: 0 },
      { gameId: 'g2', lost: 0, refused: 2 },
    ]);
    expect(lostPerRound([], [], 'me')).toEqual([]);
  });
});

// The first start after an update must not list every old round.
describe('a number another phone replaced, by age', () => {
  it.each([
    ['29 days', '2026-11-27T10:00:00.000Z', {}, 1],
    ['31 days', '2026-11-25T10:00:00.000Z', {}, 0],
    ['31 days, but the card refused it', '2026-11-25T10:00:00.000Z', { locked: 'closed' as const }, 1],
  ])('%s', (_label, resolvedAt, over, count) => {
    const notice = conflict('g1', 7, { resolvedAt, ...over });
    expect(lostPerRound([], [notice], 'me').map((round) => round.lost)).toEqual(count ? [count] : []);
    expect(unreadLostIds([notice])).toHaveLength(count);
    // In its own round it stands at any age.
    expect(groupConflicts([notice], 'g1')).toHaveLength(1);
  });

  it('outside the rounds it joins the strokes the card refused, and another round never shows it', () => {
    const notices = [conflict('g1', 5, { locked: 'closed' }), conflict('g1', 7, {})];
    expect(groupConflicts(notices, null)).toMatchObject([{ gameId: 'g1', reason: 'locked', holes: [5, 7] }]);
    expect(groupConflicts(notices, 'g2')).toMatchObject([{ gameId: 'g1', reason: 'locked', holes: [5] }]);
  });

  it('a cleared hole is no lost stroke outside the round. Inside it, and on a locked card, it is told', () => {
    const cleared = conflict('g1', 7, { localStrokes: null });
    expect(unreadLostIds([cleared])).toEqual([]);
    expect(lostPerRound([], [cleared], 'me')).toEqual([]);
    expect(groupConflicts([cleared], 'g1')).toMatchObject([{ reason: 'replaced', holes: [7] }]);
    expect(unreadLostIds([{ ...cleared, locked: 'closed' }])).toHaveLength(1);
  });
});
