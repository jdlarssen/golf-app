import { describe, expect, it } from 'vitest';
import { isPlacedElsewhere } from './teamPlacement';

/**
 * Type A (#3192): who is off the captain's team because the organiser gave them
 * a seat on another one. The team page and «Trekk meg» both read it.
 */
describe('isPlacedElsewhere', () => {
  const seat = (team_number: number | null) => ({ team_number });

  it.each([
    ['no seat in the round', undefined, { status: 'approved', seat: seat(1) }, false],
    ["the captain's team", seat(1), { status: 'approved', seat: seat(1) }, false],
    ['the teammate is moved to another team', seat(2), { status: 'approved', seat: seat(1) }, true],
    ['the captain is moved to another team', seat(1), { status: 'approved', seat: seat(2) }, true],
    ['neither has a team number', seat(null), { status: 'approved', seat: seat(null) }, false],
    ['a seat while the captain waits for the organiser', seat(null), { status: 'pending', seat: undefined }, true],
    ['the captain is approved and taken off the round: no team to compare with', seat(1), { status: 'approved', seat: undefined }, false],
  ] as const)('%s → %s', (_label, member, captain, expected) => {
    expect(isPlacedElsewhere(member, captain)).toBe(expected);
  });
});
