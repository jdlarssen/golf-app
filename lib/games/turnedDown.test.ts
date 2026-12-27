import { describe, expect, it } from 'vitest';
import { notTurnedDownFilter, organiserSaidNo, wasTurnedDown } from './turnedDown';

const PLAYER = '22222222-2222-4222-8222-222222222222';
const ORGANISER = '44444444-4444-4444-8444-444444444444';

describe('turnedDown (#3192)', () => {
  it.each([
    ['rejected', ORGANISER, true, true],
    // The round started: closed, but not the organiser's no.
    ['rejected', null, true, false],
    ['rejected', PLAYER, false, false],
    ['withdrawn', ORGANISER, false, false],
    ['approved', ORGANISER, false, false],
    ['pending', null, false, false],
  ] as const)(
    '%s, decided by %s → turned down: %s, the organiser said no: %s',
    (status, decided_by_user_id, turnedDown, saidNo) => {
      const row = { user_id: PLAYER, status, decided_by_user_id };
      expect(wasTurnedDown(row)).toBe(turnedDown);
      expect(organiserSaidNo(row)).toBe(saidNo);
    },
  );

  it('the filter for a write says the same: any other status, or a no of their own', () => {
    expect(notTurnedDownFilter(PLAYER)).toBe(`status.neq.rejected,decided_by_user_id.eq.${PLAYER}`);
  });
});
