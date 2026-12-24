import { describe, expect, it } from 'vitest';
import {
  groupPlacementError,
  groupsFromNumbers,
  groupsWithSeat,
  suggestGroup,
  suggestTeam,
  type GroupMember,
  type NumberedPlayer,
} from './cupGroups';
import type { DraftGroup } from './roundDraft';

const member = (userId: string, teamNumber: 1 | 2 | null, groupNumber: number | null): GroupMember => ({
  userId,
  teamNumber,
  groupNumber,
});

/** The drawing: two on Furu and one on Gran, all in group 1. */
const DRAWN = [member('selma', 1, 1), member('aksel', 1, 1), member('tuva', 2, 1)];

describe('the group a player can be in', () => {
  it('suggests the team that is short and the group with a free seat, as drawn', () => {
    expect(suggestTeam(DRAWN)).toBe(2);
    expect(suggestGroup(DRAWN, 2)).toBe(1);
    expect(groupsWithSeat(DRAWN, 2)[0]).toEqual({ number: 1, taken: 3 });
  });

  it('offers one new, empty group after the last one', () => {
    expect(groupsWithSeat(DRAWN, 1)).toEqual([{ number: 2, taken: 0 }]);
    expect(groupsWithSeat([], 1)).toEqual([{ number: 1, taken: 0 }]);
  });

  it('starts with the first team when nobody is signed up', () => {
    expect(suggestTeam([])).toBe(1);
  });

  it('refuses the third player of a team, a group out of reach and a player without a team', () => {
    expect(groupPlacementError(DRAWN, 1, 1)).toBe('group_full');
    expect(groupPlacementError(DRAWN, 2, 1)).toBeNull();
    expect(groupPlacementError(DRAWN, 1, 2)).toBeNull();
    expect(groupPlacementError(DRAWN, 1, 3)).toBe('invalid_group');
    expect(groupPlacementError(DRAWN, 1, 0)).toBe('invalid_group');
    expect(groupPlacementError(DRAWN, 1, 1.5)).toBe('invalid_group');
    expect(groupPlacementError(DRAWN, null, 1)).toBe('group_needs_team');
    expect(groupPlacementError(DRAWN, null, null)).toBeNull();
  });

  it('allows every group it offers', () => {
    for (const team of [1, 2] as const) {
      for (const { number } of groupsWithSeat(DRAWN, team)) {
        expect(groupPlacementError(DRAWN, team, number)).toBeNull();
      }
    }
  });
});

describe('the round starts from the numbers', () => {
  const team = (...players: [string, number | null][]): NumberedPlayer[] =>
    players.map(([id, groupNumber], i) => ({ id, hcpIndex: i, groupNumber }));
  const ids = (groups: DraftGroup[]) => groups.map((g) => [...g.team1, ...g.team2]);

  it('keeps the players of a number together, in number order', () => {
    const groups = groupsFromNumbers(
      [],
      team(['a', 2], ['b', 1], ['c', 2], ['d', 1]),
      team(['e', 1], ['f', 2], ['g', 1], ['h', 2]),
      'handicap',
    );
    expect(ids(groups)).toEqual([['b', 'd', 'e', 'g'], ['a', 'c', 'f', 'h']]);
  });

  it('fills a free seat with a player who has no group', () => {
    const groups = groupsFromNumbers([], team(['a', 1], ['b', null], ['c', null]), team(['d', 1], ['e', 1]), 'handicap');
    expect(ids(groups)).toEqual([['a', 'b', 'd', 'e']]);
  });

  it('leaves out a group that cannot be filled, and never moves a player from another number', () => {
    const groups = groupsFromNumbers([], team(['a', 1], ['b', 2], ['c', 2]), team(['d', 1], ['e', 1], ['f', 2], ['g', 2]), 'handicap');
    expect(ids(groups)).toEqual([['b', 'c', 'f', 'g']]);
  });

  const saved: DraftGroup = { team1: ['a', 'b'], team2: ['c', 'd'], swapped: ['spill:10-18'] };

  it('lets a saved group stand with its swapped opponents while the numbers agree', () => {
    for (const number of [null, 1]) {
      expect(
        groupsFromNumbers([saved], team(['a', number], ['b', number]), team(['c', number], ['d', number]), 'handicap'),
      ).toEqual([saved]);
    }
  });

  it('makes the group again when a player has moved', () => {
    const groups = groupsFromNumbers(
      [saved],
      team(['a', 1], ['b', 2], ['x', 1], ['y', 2]),
      team(['c', 1], ['d', 1], ['z', 2], ['w', 2]),
      'handicap',
    );
    expect(ids(groups)).toEqual([['a', 'x', 'c', 'd'], ['b', 'y', 'z', 'w']]);
    expect(groups[0].swapped).toEqual([]);
  });

  it('drops a saved group with a player who has left the team', () => {
    expect(groupsFromNumbers([saved], team(['a', null]), team(['c', null], ['d', null]), 'handicap')).toEqual([]);
  });
});
