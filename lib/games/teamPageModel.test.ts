import { describe, expect, it } from 'vitest';
import {
  answeredYes,
  freeSlotCount,
  hasTeamPage,
  memberState,
  hasWithdrawnTeam,
  isTeamClosed,
  isTeamOut,
  menuActions,
  onTeamUserIds,
  orderedMembers,
  ownAnswer,
  teamNote,
} from './teamPageModel';

// #2840 del 5: the web team page's rules (Type A), the same as the app's.
describe('teamPageModel', () => {
  it.each([
    ['approved', 'approved'],
    ['pending', 'pending'],
    ['rejected', 'declined'],
    ['withdrawn', 'declined'],
  ] as const)('%s reads as %s', (status, state) => {
    expect(memberState(status)).toBe(state);
  });

  it('orders yes, waiting, no, and keeps the server order within each', () => {
    const rows = [
      { id: 'a', status: 'rejected' as const },
      { id: 'b', status: 'pending' as const },
      { id: 'c', status: 'approved' as const },
      { id: 'd', status: 'pending' as const },
    ];
    expect(orderedMembers(rows).map((r) => r.id)).toEqual(['c', 'b', 'd', 'a']);
  });

  it.each([
    [4, 3, 0],
    [4, 2, 1],
    [4, 0, 3],
    [2, 2, 0],
    [null, 0, 0],
  ])('team of %s with %s rows has %s free seats', (size, rows, free) => {
    expect(freeSlotCount(size, rows)).toBe(free);
  });

  it('counts the captain as a yes and leaves out those who said no', () => {
    expect(
      answeredYes({ status: 'approved' }, [
        { status: 'approved' },
        { status: 'pending' },
        { status: 'rejected' },
      ], false),
    ).toEqual({ yes: 2, of: 3 });
  });

  it.each([
    [{ status: 'pending', isGuest: false }, ['resend', 'remove']],
    [{ status: 'approved', isGuest: false, hasSeat: true }, ['transfer', 'remove']],
    // #3192: said yes, but waits off the list for the organiser (0228 refuses).
    [{ status: 'approved', isGuest: false }, ['remove']],
    [{ status: 'approved', isGuest: true, hasSeat: true }, ['remove']],
    [{ status: 'approved', isGuest: false, hasSeat: true, seatOnly: true }, []],
    [{ status: 'rejected', isGuest: false }, []],
    [{ status: 'withdrawn', isGuest: false }, []],
  ] as const)('menu for %j is %j', (member, actions) => {
    expect(menuActions(member, false)).toEqual(actions);
  });

  it('#3192: on the team are the captain, those who said yes and those who have not answered', () => {
    const members = [
      { userId: 'yes', status: 'approved' },
      { userId: 'waits', status: 'pending' },
      { userId: 'said-no', status: 'rejected' },
      { userId: 'left', status: 'withdrawn' },
      { userId: 'elsewhere', status: 'approved', onOtherTeam: true },
    ] as const;
    expect(onTeamUserIds({ userId: 'captain' }, members)).toEqual(['captain', 'yes', 'waits']);
    expect(onTeamUserIds(null, members)).toEqual(['yes', 'waits']);
  });

  it('#3192: a captain who is not in the round removes nobody', () => {
    const seated = { status: 'approved', isGuest: false, hasSeat: true } as const;
    expect(menuActions(seated, true)).toEqual(['transfer']);
    expect(menuActions({ status: 'pending', isGuest: false }, true)).toEqual(['resend']);
    expect(menuActions({ status: 'approved', isGuest: false }, true)).toEqual([]);
  });

  it('#3192: a captain with a closed request and a seat again is on the team, which cannot be changed', () => {
    const back = { status: 'withdrawn', closedBy: 'self', hasSeat: true } as const;
    expect([hasWithdrawnTeam(back), isTeamOut(back), isTeamClosed(back)]).toEqual([false, false, true]);
    expect(answeredYes(back, [{ status: 'approved' }], false)).toEqual({ yes: 2, of: 2 });
    const gone = { status: 'withdrawn', closedBy: 'self' } as const;
    expect([hasWithdrawnTeam(gone), isTeamOut(gone), isTeamClosed(gone)]).toEqual([true, true, true]);
  });

  // The way to the team page after signing up (#2840 del 5): the captain, and a
  // teammate who has not said no. The app's «Se laget» uses the same rule.
  it.each([
    [{ status: 'approved', is_team_captain: true, team_request_id: null }, true],
    [{ status: 'pending', is_team_captain: true, team_request_id: null }, true],
    [{ status: 'approved', is_team_captain: false, team_request_id: 'cap' }, true],
    [{ status: 'pending', is_team_captain: false, team_request_id: 'cap' }, true],
    [{ status: 'rejected', is_team_captain: false, team_request_id: 'cap' }, false],
    [{ status: 'withdrawn', is_team_captain: true, team_request_id: null }, false],
    [{ status: 'approved', is_team_captain: false, team_request_id: null }, false],
  ] as const)('hasTeamPage(%o) is %s', (row, expected) => {
    expect(hasTeamPage(row)).toBe(expected);
  });

  it('has no team page without a request row', () => {
    expect(hasTeamPage(null)).toBe(false);
  });

  // #3192: the text on the team page names whoever answered.
  it.each([
    ['their own no', 'approved', 'self', 'self'],
    ['their own no, and then the team was turned down', 'rejected', 'self', 'self'],
    ['the organiser turned down the team', 'rejected', 'organiser', 'team'],
    ['the organiser turned down only them', 'approved', 'organiser', 'organiser'],
    ['the captain left, after the organiser turned them down', 'withdrawn', 'organiser', 'organiser'],
    ['nobody answered', 'rejected', undefined, 'none'],
  ] as const)('%s', (_label, captainStatus, closedBy, answer) => {
    const captainClosedBy = captainStatus === 'rejected' ? { closedBy: 'organiser' as const } : {};
    expect(
      ownAnswer({
        myRowId: 'me',
        myStatus: 'rejected',
        captain: { status: captainStatus, ...captainClosedBy },
        members: [{ requestId: 'other', closedBy: 'self' }, { requestId: 'me', ...(closedBy ? { closedBy } : {}) }],
      }),
    ).toBe(answer);
  });

  it.each(['self', 'organiser', undefined] as const)('a seat in the round on another team comes first (%s)', (closedBy) => {
    expect(
      ownAnswer({
        myRowId: 'me',
        myStatus: 'rejected',
        captain: { status: 'rejected', closedBy: 'organiser' },
        members: [{ requestId: 'me', hasSeat: true, ...(closedBy ? { closedBy } : {}) }],
      }),
    ).toBe('elsewhere');
  });

  // An open request says where the player stands now, not only what they answered.
  it.each([
    ['approved', {}, 'in'],
    ['pending', {}, 'waiting'],
    ['approved', { onOtherTeam: true }, 'elsewhere'],
    ['pending', { onOtherTeam: true }, 'elsewhere'],
    ['approved', { notInRound: true }, 'none'],
    // Seated, but the captain is out: the server names no other team.
    ['approved', { hasSeat: true }, 'in'],
  ] as const)('an open request, %s with %j, reads as %s', (myStatus, place, answer) => {
    expect(
      ownAnswer({ myRowId: 'me', myStatus, captain: { status: 'approved' }, members: [{ requestId: 'me', ...place }] }),
    ).toBe(answer);
  });

  it.each([
    ['before the start, where the row holds its seat', false, { yes: 2, of: 4 }],
    ['after the start, where only those on the team count', true, { yes: 2, of: 3 }],
  ])('one who said yes and is not in the round is no yes, and one on another team is not on this one: %s', (_label, started, counted) => {
    expect(
      answeredYes({ status: 'approved' }, [
        { status: 'approved' },
        { status: 'approved', notInRound: true },
        { status: 'approved', onOtherTeam: true },
        { status: 'pending' },
      ], started),
    ).toEqual(counted);
  });

  it('a captain who is not in the round is no yes, and not counted', () => {
    expect(answeredYes({ status: 'approved', notInRound: true }, [{ status: 'approved' }], false)).toEqual({ yes: 1, of: 1 });
  });

  it('the round started with the team unanswered: the no to one teammate is not a no to the team', () => {
    expect(
      ownAnswer({ myRowId: 'me', myStatus: 'rejected', captain: { status: 'rejected' }, members: [{ requestId: 'me', closedBy: 'organiser' }] }),
    ).toBe('organiser');
  });
});

describe('teamNote (#3192): the box at the bottom of the team page', () => {
  const OPEN = { started: false, signupsClosed: false, inCup: false };
  const CLOSED = { started: false, signupsClosed: true, inCup: false };
  const CUP = { started: false, signupsClosed: true, inCup: true };
  const STARTED = { started: true, signupsClosed: true, inCup: false };
  const IN = { status: 'approved' as const };
  const OUT = { status: 'approved' as const, notInRound: true as const };
  const WITHDRAWN = { status: 'withdrawn' as const, closedBy: 'self' as const };

  it.each([
    ['in the round', IN, OPEN, 'captain'],
    ['in the round, signups closed', IN, CLOSED, null],
    ['taken out', OUT, OPEN, 'mustBeAdded'],
    ['taken out, signups closed', OUT, CLOSED, 'mustBeAdded'],
    ['taken out, and the cup sets the players', OUT, CUP, null],
    ['taken out, and the round has started', OUT, STARTED, null],
    ['withdrew the team', WITHDRAWN, OPEN, null],
  ] as const)('the captain: %s', (_label, captain, when, note) => {
    expect(
      teamNote({ kind: 'captain', myRowId: 'cap', myStatus: captain.status, captain, members: [], ...when }),
    ).toBe(note);
  });

  it.each([
    ['on the team', 'approved', {}, IN, OPEN, 'member'],
    ['has not answered', 'pending', {}, IN, OPEN, 'member'],
    ['on the team, signups closed', 'approved', {}, IN, CLOSED, null],
    ['taken out', 'approved', { notInRound: true }, IN, OPEN, 'mustBeAdded'],
    ['taken out, and so is the captain', 'approved', { notInRound: true }, OUT, OPEN, 'mustBeAdded'],
    ['taken out, signups closed', 'approved', { notInRound: true }, IN, CLOSED, 'mustBeAdded'],
    ['taken out, and the cup sets the players', 'approved', { notInRound: true }, IN, CUP, null],
    ['taken out, and the round has started', 'approved', { notInRound: true }, IN, STARTED, null],
    ['the captain is taken out', 'approved', { hasSeat: true }, OUT, OPEN, null],
    ['has not answered, and the captain is taken out', 'pending', {}, OUT, OPEN, null],
    ['the captain withdrew the team', 'approved', { hasSeat: true }, WITHDRAWN, OPEN, null],
    ['said no', 'rejected', { closedBy: 'self' }, IN, OPEN, null],
    ['nobody answered before the start', 'rejected', {}, IN, OPEN, null],
    ['on another team', 'approved', { onOtherTeam: true }, IN, OPEN, null],
  ] as const)('a teammate: %s', (_label, myStatus, place, captain, when, note) => {
    expect(
      teamNote({ kind: 'member', myRowId: 'me', myStatus, captain, members: [{ requestId: 'me', ...place }], ...when }),
    ).toBe(note);
  });
});
