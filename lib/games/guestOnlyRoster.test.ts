import { describe, it, expect } from 'vitest';
import { guestOnlyGroups, guestOnlyRoster } from './guestOnlyRoster';
import type { GameMode } from '@/lib/scoring/modes/types';

/**
 * #2570: a round where every chosen player is a guest has nobody who can log
 * in and enter scores. The owner's choice (C): it stops, whatever the signup
 * mode. The wizard (`useGameFormState`) and the publish actions read this one
 * rule, so they cannot disagree.
 */
describe('guestOnlyRoster (#2570)', () => {
  const guests = new Set(['g1', 'g2', 'g3', 'g4']);

  it.each<[string, Parameters<typeof guestOnlyRoster>[0], ReturnType<typeof guestOnlyRoster>]>([
    ['fire gjester → block', { playerIds: ['g1', 'g2', 'g3', 'g4'], guestIds: guests, inviteEmailCount: 0 }, 'block'],
    ['én gjest → block', { playerIds: ['g1'], guestIds: guests, inviteEmailCount: 0 }, 'block'],
    ['én registrert spiller blant gjestene → none', { playerIds: ['g1', 'g2', 'u1'], guestIds: guests, inviteEmailCount: 0 }, 'none'],
    ['null valgte → none', { playerIds: [], guestIds: guests, inviteEmailCount: 0 }, 'none'],
    [
      'gjester pluss en e-postinvitasjon → none (den inviterte får konto)',
      { playerIds: ['g1', 'g2'], guestIds: guests, inviteEmailCount: 1 },
      'none',
    ],
    ['samme gjest to ganger → block', { playerIds: ['g1', 'g1'], guestIds: guests, inviteEmailCount: 0 }, 'block'],
    ['ingen gjester i det hele tatt → none', { playerIds: ['u1', 'u2'], guestIds: new Set(), inviteEmailCount: 0 }, 'none'],
  ])('%s', (_label, input, expected) => {
    expect(guestOnlyRoster(input)).toBe(expected);
  });
});

// #3174: who enters strokes follows the flight, so the groups are read from the
// rows the wizard sends. `g…` is a guest.
describe('guestOnlyGroups (#3174)', () => {
  const guestIds = new Set(['g1', 'g2', 'g3', 'g4', 'g5', 'g6']);
  const rows = (...teams: [team: number | null, flight: number | null, ids: string[]][]) =>
    teams.flatMap(([team_number, flight_number, ids]) => ids.map((user_id) => ({ user_id, team_number, flight_number })));

  it.each<[string, GameMode, ReturnType<typeof rows>, ReturnType<typeof guestOnlyGroups>]>([
    ['a team of guests in Texas', 'texas_scramble', rows([1, 1, ['a', 'b', 'c']], [2, 2, ['g1', 'g2', 'g3']]), { unit: 'team', numbers: [2] }],
    ['two teams of guests', 'shamble', rows([1, 1, ['g1', 'g2']], [2, 2, ['a', 'b']], [3, 3, ['g3', 'g4']]), { unit: 'team', numbers: [1, 3] }],
    ['a guest with a player with an account', 'texas_scramble', rows([1, 1, ['a', 'b', 'g1']], [2, 2, ['c', 'g2', 'g3']]), null],
    ['four players or fewer enter strokes for everybody', 'texas_scramble', rows([1, 1, ['a', 'b']], [2, 2, ['g1', 'g2']]), null],
    ['best ball: a pair of guests out with a pair that has an account', 'best_ball', rows([1, 1, ['g1', 'g2']], [2, 1, ['a', 'b']], [3, 2, ['c', 'd']]), null],
    ['best ball: the flight has only guests', 'best_ball', rows([1, 1, ['a', 'b']], [2, 1, ['c', 'd']], [3, 2, ['g1', 'g2']]), { unit: 'flight', numbers: [2] }],
    ['Florida: two teams go out together', 'florida_scramble', rows([1, 1, ['a', 'b', 'c']], [2, 1, ['g1', 'g2', 'g3']]), null],
    ['Florida: both teams in the flight are guests', 'florida_scramble', rows([1, 1, ['a', 'b', 'c']], [3, 2, ['g1', 'g2', 'g3']], [4, 2, ['g4', 'g5', 'g6']]), { unit: 'team', numbers: [3, 4] }],
    ['every player for themselves has no group yet', 'stableford', rows([null, null, ['a', 'g1', 'g2', 'g3', 'g4']]), null],
    ['nobody chosen', 'texas_scramble', [], null],
  ])('%s', (_label, gameMode, players, expected) => {
    expect(guestOnlyGroups({ gameMode, players, guestIds })).toEqual(expected);
  });

  it('on the start list the flights are named, in a round where every player is for themselves', () => {
    const players = rows([null, 1, ['a', 'g1']], [null, 2, ['g2', 'g3']], [null, null, ['g4']]);
    expect(guestOnlyGroups({ gameMode: 'stableford', players, guestIds, unit: 'flight' })).toEqual({ unit: 'flight', numbers: [2] });
  });
});
