import { describe, expect, it } from 'vitest';
import { notTurnedDownFilter, wasTurnedDown } from './turnedDown';

const PLAYER = '22222222-2222-4222-8222-222222222222';
const ORGANISER = '44444444-4444-4444-8444-444444444444';

describe('turnedDown (#3192)', () => {
  it.each([
    ['rejected', ORGANISER, true],
    ['rejected', null, true],
    ['rejected', PLAYER, false],
    ['withdrawn', ORGANISER, false],
    ['approved', ORGANISER, false],
    ['pending', null, false],
  ] as const)('%s, decided by %s → turned down: %s', (status, decided_by_user_id, expected) => {
    expect(wasTurnedDown({ user_id: PLAYER, status, decided_by_user_id })).toBe(expected);
  });

  it('the filter for a write says the same: any other status, or a no of their own', () => {
    expect(notTurnedDownFilter(PLAYER)).toBe(`status.neq.rejected,decided_by_user_id.eq.${PLAYER}`);
  });
});
