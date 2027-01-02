// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#2748): the reads behind the signup rule. Every row the rule needs,
 * filtered to this player and this round, and a failed read never reads as
 * «not a member» (#1863).
 */

const ME = '11111111-1111-4111-8111-111111111111';
const ORGANISER = '33333333-3333-4333-8333-333333333333';
const GROUP = '55555555-5555-4555-8555-555555555555';
const GAME_ID = '22222222-2222-4222-8222-222222222222';

let answers: Record<string, QueryResponse | ((op: QueryOp) => QueryResponse)>;
const fake = createAdminClientMock({
  respond: (op) => {
    const answer = answers[op.table];
    if (typeof answer === 'function') return answer(op);
    return answer ?? { data: null };
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

// #3174: the rule has its own test (`formerGuests.test.ts`).
const releaseFormerGuests = vi.fn<(gameId: string) => Promise<void>>(async () => {});
vi.mock('@/lib/games/formerGuests', () => ({
  releaseFormerGuests: (gameId: string) => releaseFormerGuests(gameId),
}));

// Its own suite proves the count; here only what the rule makes of it.
const seatsMock = vi.fn<(games: readonly unknown[]) => Promise<Map<string, GameSeats>>>();
vi.mock('./getRegistrationSeats', () => ({
  getRegistrationSeats: (games: readonly unknown[]) => seatsMock(games),
}));

import type { GameSeats } from './seatCapacity';
import { loadSignupFacts, type SignupFactsGame } from './loadSignupFacts';

const GAME: SignupFactsGame = {
  id: GAME_ID,
  group_id: null,
  registration_mode: 'open',
  let_friends_skip_gate: false,
  created_by: ORGANISER,
  game_mode: 'wolf',
  mode_config: { kind: 'wolf' } as SignupFactsGame['mode_config'],
};
const CLUB_GATED: SignupFactsGame = {
  ...GAME,
  group_id: GROUP,
  registration_mode: 'manual_approval',
  let_friends_skip_gate: true,
};
const friendship = {
  id: 'f',
  requester_id: ME,
  addressee_id: ORGANISER,
  status: 'accepted',
};

const filtersOf = (table: string) => fake.ops.find((op) => op.table === table)?.filters ?? [];
const FAILED = { error: { message: 'boom' } };

beforeEach(() => {
  fake.reset();
  releaseFormerGuests.mockReset().mockResolvedValue(undefined);
  seatsMock.mockReset();
  seatsMock.mockResolvedValue(new Map());
  answers = {
    users: { data: { profile_completed_at: '2026-01-01T00:00:00Z', email: 'me@example.test' } },
  };
});

describe('loadSignupFacts', () => {
  it('a finished profile with no link to the round', async () => {
    await expect(loadSignupFacts(GAME, ME)).resolves.toEqual({
      profileCompleted: true,
      isAlreadyRegistered: false,
      requestView: 'none',
      hasPendingInvitation: false,
      isClubMember: false,
      viewerIsFriend: false,
      ownRequestCancellable: false,
      refusal: null,
      isFull: false,
      seats: null,
    });
    expect(fake.ops.map((op) => op.table)).toEqual([
      'users',
      'game_players',
      'game_registration_requests',
      'invitations',
    ]);
  });

  it('reads this player in this round', async () => {
    await loadSignupFacts(GAME, ME);
    expect(filtersOf('users')).toContainEqual({ op: 'eq', column: 'id', value: ME });
    for (const table of ['game_players', 'game_registration_requests']) {
      expect(filtersOf(table)).toEqual(
        expect.arrayContaining([
          { op: 'eq', column: 'game_id', value: GAME_ID },
          { op: 'eq', column: 'user_id', value: ME },
        ]),
      );
    }
  });

  it('a profile without a finished form, and no row at all, count as not completed', async () => {
    answers.users = { data: { profile_completed_at: null, email: 'me@example.test' } };
    expect((await loadSignupFacts(GAME, ME)).profileCompleted).toBe(false);
    answers.users = { data: null };
    expect((await loadSignupFacts(GAME, ME)).profileCompleted).toBe(false);
  });

  it('a row on the roster counts, withdrawn or not: the query does not filter on it', async () => {
    answers.game_players = { data: { game_id: GAME_ID } };
    expect((await loadSignupFacts(GAME, ME)).isAlreadyRegistered).toBe(true);
    expect(filtersOf('game_players').map((f) => f.column)).not.toContain('withdrawn_at');
  });

  it('an open invitation on the address counts, not an accepted or expired one', async () => {
    answers.invitations = { data: [{ id: 'i' }] };
    const before = Date.now();
    expect((await loadSignupFacts(GAME, ME)).hasPendingInvitation).toBe(true);
    const filters = filtersOf('invitations');
    expect(filters).toEqual(
      expect.arrayContaining([
        { op: 'eq', column: 'game_id', value: GAME_ID },
        { op: 'is', column: 'accepted_at', value: null },
      ]),
    );
    expect(filters.find((f) => f.column === 'email')?.op).toBe('imatch');
    const expiry = filters.find((f) => f.column === 'expires_at');
    expect(expiry?.op).toBe('gt');
    expect(Date.parse(String(expiry?.value))).toBeGreaterThanOrEqual(before);
  });

  // #3174: it gives a place in an ordinary cup match, and none on a round with matches.
  it.each([
    ['an ordinary cup match', { tournament_id: 'cup' }, [], true],
    ['a round that matches read', { tournament_id: 'cup' }, [{ id: 'match' }], false],
    ["a group's scorecard", { tournament_id: 'cup', is_round_card: true }, [], false],
  ])('an open invitation to %s', async (_what, links, matches, expected) => {
    answers.invitations = { data: [{ id: 'inv' }] };
    answers.games = { data: matches };
    expect((await loadSignupFacts({ ...GAME, ...links }, ME)).hasPendingInvitation).toBe(expected);
  });

  it('a request and a captain row get their view; the captain is asked only for an approved child', async () => {
    answers.game_registration_requests = { data: { status: 'pending', team_request_id: null } };
    expect((await loadSignupFacts(GAME, ME)).requestView).toBe('self_request');
    answers.game_registration_requests = { data: { status: 'pending', team_request_id: 'c' } };
    expect((await loadSignupFacts(GAME, ME)).requestView).toBe('captain_invited');

    answers.game_registration_requests = (op) =>
      op.filters.some((f) => f.column === 'id')
        ? { data: { status: 'pending' } }
        : { data: { status: 'approved', team_request_id: 'c' } };
    expect((await loadSignupFacts(GAME, ME)).requestView).toBe('team_awaiting_approval');
  });

  // #3192: the rule is `oldRequestAnswer`. Here: which rows are asked, and that a failed read throws.
  const CLOSED = { game_id: GAME_ID, user_id: ME, team_request_id: null, is_team_captain: false, brought_by_user_id: null, decided_by_user_id: null };
  it.each([
    ['the organiser said no', { status: 'rejected', decided_by_user_id: ORGANISER }, null, 'request_rejected'],
    ['a captain who withdrew the team', { status: 'withdrawn', is_team_captain: true }, null, 'organiser_must_add'],
    ['the player took it back', { status: 'withdrawn' }, null, null],
    ['the player said no to a captain', { status: 'rejected', decided_by_user_id: ME, team_request_id: 'c' }, null, null],
    ['it waits', { status: 'pending' }, null, null],
    ['the organiser said no, and added the player later', { status: 'rejected', decided_by_user_id: ORGANISER }, { game_id: GAME_ID }, null],
  ])('a new request is refused when %s', async (_what, row, seat, refusal) => {
    answers.game_registration_requests = { data: { ...CLOSED, ...row } };
    answers.game_players = { data: seat };
    expect((await loadSignupFacts(GAME, ME)).refusal).toBe(refusal);
  });

  it('asks about the club only for a club round, and about friends only behind the gate', async () => {
    await loadSignupFacts(GAME, ME);
    expect(fake.ops.map((op) => op.table)).not.toContain('group_members');
    expect(fake.ops.map((op) => op.table)).not.toContain('friendships');

    await loadSignupFacts({ ...CLUB_GATED, let_friends_skip_gate: false }, ME);
    expect(fake.ops.map((op) => op.table)).not.toContain('friendships');

    answers.group_members = { data: { user_id: ME } };
    answers.friendships = { data: [friendship] };
    await expect(loadSignupFacts(CLUB_GATED, ME)).resolves.toMatchObject({
      isClubMember: true,
      viewerIsFriend: true,
    });
    expect(filtersOf('group_members')).toEqual(
      expect.arrayContaining([
        { op: 'eq', column: 'group_id', value: GROUP },
        { op: 'eq', column: 'user_id', value: ME },
      ]),
    );
  });

  it('a friend of someone else is not a friend of the organiser', async () => {
    answers.friendships = { data: [{ ...friendship, addressee_id: 'someone-else' }] };
    expect((await loadSignupFacts(CLUB_GATED, ME)).viewerIsFriend).toBe(false);
  });

  it.each(['users', 'game_players', 'game_registration_requests', 'invitations', 'group_members', 'friendships'])(
    'a failed read of %s throws',
    async (table) => {
      answers[table] = FAILED;
      await expect(loadSignupFacts(CLUB_GATED, ME)).rejects.toBeTruthy();
    },
  );

  // #2837: full is the terminliste's «Fullt» on the seat count the claim uses.
  it.each<[string, GameSeats | undefined, boolean]>([
    ['seats left', { kind: 'capped', cap: 12, held: 11 }, false],
    ['at the cap', { kind: 'capped', cap: 12, held: 12 }, true],
    ['over the cap (approved past it)', { kind: 'capped', cap: 12, held: 13 }, true],
    ['no cap', undefined, false],
  ])('full from the seats: %s', async (_name, seats, isFull) => {
    seatsMock.mockResolvedValue(seats ? new Map([[GAME_ID, seats]]) : new Map());
    const facts = await loadSignupFacts(GAME, ME);
    expect(facts.isFull).toBe(isFull);
    expect(facts.seats).toEqual(seats ?? null);
    expect(seatsMock).toHaveBeenCalledWith([
      { id: GAME_ID, game_mode: 'wolf', mode_config: { kind: 'wolf' } },
    ]);
  });

  it('matchplay is not counted: the side picker on the website says which side has room', async () => {
    const facts = await loadSignupFacts({ ...GAME, game_mode: 'singles_matchplay' }, ME);
    expect(facts).toMatchObject({ isFull: false, seats: null });
    expect(seatsMock).not.toHaveBeenCalled();
  });

  it('a failed seat read is not full: the form shows and the claim decides', async () => {
    seatsMock.mockRejectedValue(new Error('boom'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(loadSignupFacts(GAME, ME)).resolves.toMatchObject({ isFull: false, seats: null });
    spy.mockRestore();
  });

  it.each<[string, Record<string, unknown> | null, boolean]>([
    ['your own request, waiting', { status: 'pending', team_request_id: null, is_team_captain: false, brought_by_user_id: null }, true],
    ['a captain\'s team request', { status: 'pending', team_request_id: null, is_team_captain: true, brought_by_user_id: null }, false],
    ['a captain put you on a team', { status: 'pending', team_request_id: 'c', is_team_captain: false, brought_by_user_id: null }, false],
    ['a guest someone brought', { status: 'pending', team_request_id: null, is_team_captain: false, brought_by_user_id: 'h' }, false],
    ['answered', { status: 'rejected', team_request_id: null, is_team_captain: false, brought_by_user_id: null }, false],
    ['withdrawn', { status: 'withdrawn', team_request_id: null, is_team_captain: false, brought_by_user_id: null }, false],
    ['no request', null, false],
  ])('the request can be withdrawn here: %s', async (_name, row, cancellable) => {
    answers.game_registration_requests = { data: row };
    expect((await loadSignupFacts(GAME, ME)).ownRequestCancellable).toBe(cancellable);
  });

  it('a guest who has got an account can withdraw the request, as every player (#3174)', async () => {
    const row = { status: 'pending', team_request_id: null, is_team_captain: false, brought_by_user_id: 'h' as string | null };
    answers.game_registration_requests = () => ({ data: { ...row } });
    releaseFormerGuests.mockImplementation(async () => {
      row.brought_by_user_id = null;
    });
    await expect(loadSignupFacts(GAME, ME)).resolves.toMatchObject({ requestView: 'self_request', ownRequestCancellable: true });
    expect(releaseFormerGuests.mock.calls).toEqual([[GAME_ID]]);
  });

  it.each([
    ['your own request', { status: 'pending', team_request_id: null, is_team_captain: false, brought_by_user_id: null }],
    ['an answered request', { status: 'rejected', team_request_id: null, is_team_captain: false, brought_by_user_id: 'h' }],
    ['no request', null],
  ])('%s: nobody to let go', async (_name, row) => {
    answers.game_registration_requests = { data: row };
    await loadSignupFacts(GAME, ME);
    expect(releaseFormerGuests).not.toHaveBeenCalled();
  });

  it('a failed read of the captain throws', async () => {
    answers.game_registration_requests = (op) =>
      op.filters.some((f) => f.column === 'id')
        ? FAILED
        : { data: { status: 'approved', team_request_id: 'c' } };
    await expect(loadSignupFacts(GAME, ME)).rejects.toBeTruthy();
  });
});
