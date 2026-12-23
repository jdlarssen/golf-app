import { describe, it, expect } from 'vitest';
import {
  MAX_PERSONAL_CUP_MATCHES,
  MAX_PERSONAL_CUP_PLAYERS,
  exceedsPersonalMatchCap,
  exceedsPersonalPlayerCap,
} from './limits';

describe('personal cup limits', () => {
  it('the match cap fits the heaviest round drawn, for every group the player cap allows (#3174)', () => {
    // Best ball, singles on each six and singles on each third hole: 27 a group.
    const groups = Math.floor(MAX_PERSONAL_CUP_PLAYERS / 4);
    expect(27 * groups).toBeLessThanOrEqual(MAX_PERSONAL_CUP_MATCHES);
  });

  describe('exceedsPersonalMatchCap', () => {
    it.each<[number, boolean, boolean]>([
      // [totalMatches, isAdmin, expected]
      [MAX_PERSONAL_CUP_MATCHES, false, false], // at the cap → allowed
      [MAX_PERSONAL_CUP_MATCHES + 1, false, true], // over the cap → blocked
      [28, false, false], // the submitted 8+8+12 Ryder Cup setup
      [0, false, false],
      [1, false, false],
      [MAX_PERSONAL_CUP_MATCHES + 1, true, false], // admin is uncapped
    ])('total=%i admin=%s → %s', (total, isAdmin, expected) => {
      expect(exceedsPersonalMatchCap(total, isAdmin)).toBe(expected);
    });
  });

  describe('exceedsPersonalPlayerCap', () => {
    it.each<[number, boolean, boolean]>([
      // [distinctPlayers, isAdmin, expected]
      [MAX_PERSONAL_CUP_PLAYERS, false, false], // at the cap → allowed
      [MAX_PERSONAL_CUP_PLAYERS + 1, false, true], // over the cap → blocked
      [34, false, false], // 16+16 players + two captains
      [0, false, false],
      [16, false, false],
      [MAX_PERSONAL_CUP_PLAYERS + 1, true, false], // admin is uncapped
    ])('distinct=%i admin=%s → %s', (distinct, isAdmin, expected) => {
      expect(exceedsPersonalPlayerCap(distinct, isAdmin)).toBe(expected);
    });
  });
});
