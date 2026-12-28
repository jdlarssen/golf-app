import { describe, expect, it } from 'vitest';
import { isKnockoutPlayerTwice, KNOCKOUT_PLAYER_TWICE } from './ballGuard';
import { ROUND_REFUSED } from './refusals';

describe('ballGuard (#3199)', () => {
  it('recognises a player who is in another ball, by the same word as the round uses', () => {
    expect(Object.keys(ROUND_REFUSED)).toContain(KNOCKOUT_PLAYER_TWICE);
    expect(isKnockoutPlayerTwice(new Error(`roster insert: ${KNOCKOUT_PLAYER_TWICE}`))).toBe(true);
    expect(isKnockoutPlayerTwice({ message: 'knockout_setup_locked' })).toBe(false);
    expect(isKnockoutPlayerTwice(null)).toBe(false);
  });
});
