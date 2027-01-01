// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { buildSupabaseMock, type QueryResult } from '@/tests/serverActionMocks';
import { tableDouble, type TableRow } from '@/tests/tableDouble';

/**
 * Type A (#2840): the team page's read and actions, shared by the web and the
 * app's route. The ownership checks live in the core: only the team's current
 * captain manages it, and an invitation is only ever the caller's own. Moved
 * here from `teamActions.test.ts`; new in #2840 is `addTeamMemberCore`.
 */

vi.mock('@/lib/games/joinTeeGenders');

const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => revalidateTagMock(...args),
}));

const notifyMock = vi.fn<(...args: unknown[]) => Promise<{ shouldAlsoSendMail: boolean }>>(
  async () => ({ shouldAlsoSendMail: false }),
);
vi.mock('@/lib/notifications/notify', () => ({
  notify: (...args: unknown[]) => notifyMock(...args),
}));

const notifyInvitedToTeamMock = vi.fn<
  (...args: unknown[]) => Promise<{ shouldAlsoSendMail: boolean }>
>(async () => ({ shouldAlsoSendMail: false }));
vi.mock('@/lib/notifications/notifyInvitedToTeam', () => ({
  notifyInvitedToTeam: (...args: unknown[]) => notifyInvitedToTeamMock(...args),
}));

const readFriendIdsMock = vi.fn<(userId: string) => Promise<string[]>>();
vi.mock('@/lib/friends/getFriendIds', () => ({
  readFriendIds: (userId: string) => readFriendIdsMock(userId),
}));

const confirmMock = vi.fn(async () => {});
vi.mock('@/lib/games/confirmParticipation', () => ({
  maybeAutoConfirmParticipation: (...args: unknown[]) => confirmMock(...(args as [])),
}));
const markReadMock = vi.fn(async () => {});
vi.mock('@/lib/notifications/markRead', () => ({
  markReadOnVisit: (...args: unknown[]) => markReadMock(...(args as [])),
}));

let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

const getGameByShortIdMock = vi.fn();
vi.mock('@/lib/games/getGameByShortId', () => ({
  getGameByShortId: (shortId: string) => getGameByShortIdMock(shortId),
}));

vi.mock('@/lib/auth/registrationRateLimit', () => ({
  consumeRegistrationRateLimit: async () => ({ ok: true }),
}));

import {
  addTeamMemberCore,
  attachToCaptainTeamCore,
  loadTeamDashboard,
  onTeamPageVisit,
  removeTeamMemberCore,
  resendTeamInviteCore,
  transferCaptaincyCore,
} from './teamDashboardCore';
import { openCaptainRequest } from './captainRequest';
import { acceptTeamInviteCore, declineTeamInviteCore } from './teamRegistrationCore';
import { menuActions, ownAnswer } from './teamPageModel';
import { withdrawSelf } from './withdrawSelf';

const CAPTAIN_ID = '11111111-1111-4111-8111-111111111111';
const SECOND_FRIEND_SEAT_ID = '99999999-9999-4999-8999-999999999999';
const GAME_ID = '22222222-2222-4222-8222-222222222222';
const CAPTAIN_REQUEST_ID = '33333333-3333-4333-8333-333333333333';
const ORGANISER_ID = '44444444-4444-4444-8444-444444444444';
const MATE_ID = '55555555-5555-4555-8555-555555555555';
const FRIEND_ID = '66666666-6666-4666-8666-666666666666';
const CHILD_REQUEST_ID = '77777777-7777-4777-8777-777777777777';
const OLD_REQUEST_ID = '88888888-8888-4888-8888-888888888888';
const SHORT_ID = 'abc12345';
const DB_ERR = { message: 'connection reset', code: '' };

const PROFILE_OK: QueryResult = { data: { profile_completed_at: '2026-01-01T00:00:00Z' }, error: null };
/** `removeTeamMemberCore`: the approved captain is in the round (#3192). */
const CAPTAIN_SEAT: QueryResult = { data: { user_id: 'captain' }, error: null };
const CAPTAIN_DISPLAY: QueryResult = {
  data: { name: 'Kaptein', nickname: null, email: 'kaptein@example.com' },
  error: null,
};

function makeGame(overrides: Record<string, unknown> = {}) {
  return {
    id: GAME_ID,
    name: 'Sommercup 2026',
    short_id: SHORT_ID,
    status: 'scheduled',
    registration_mode: 'open',
    registration_type: 'team',
    game_mode: 'texas_scramble',
    mode_config: { kind: 'texas_scramble', team_size: 3, teams_count: 4, team_handicap_pct: 10 },
    signups_closed_at: null,
    scheduled_tee_off_at: '2026-06-12T15:30:00Z',
    created_by: ORGANISER_ID,
    courses: { name: 'Bjaavann' },
    ...overrides,
  };
}

function calls(table: string, method: string) {
  return adminMock.__fromCalls.filter((c) => c.table === table && c.method === method);
}
function anyWrites() {
  return adminMock.__fromCalls.filter((c) => ['insert', 'update', 'upsert', 'delete'].includes(c.method));
}
function filtersAfter(table: string, method: string): unknown[][] {
  const all = adminMock.__fromCalls;
  const start = all.findIndex((c) => c.table === table && c.method === method);
  if (start === -1) return [];
  const filters: unknown[][] = [];
  for (const call of all.slice(start + 1)) {
    if (call.method !== 'eq') break;
    filters.push(call.args);
  }
  return filters;
}

beforeEach(() => {
  vi.clearAllMocks();
  adminMock = buildSupabaseMock([]);
  getGameByShortIdMock.mockResolvedValue(makeGame());
  readFriendIdsMock.mockResolvedValue([FRIEND_ID, MATE_ID]);
});

describe('remove and resend follow the captaincy (#2358)', () => {
  const NEW_CAPTAIN_ID = '99999999-9999-4999-8999-999999999999';
  const childRow = (status = 'approved'): QueryResult => ({
    data: {
      id: CHILD_REQUEST_ID,
      game_id: GAME_ID,
      user_id: MATE_ID,
      team_request_id: CAPTAIN_REQUEST_ID,
      team_name: 'Bjørka',
      status,
    },
    error: null,
  });
  const captainRow = (userId: string, status = 'approved'): QueryResult => ({
    data: { user_id: userId, team_name: 'Bjørka', status },
    error: null,
  });
  const input = { shortId: SHORT_ID, requestId: CHILD_REQUEST_ID };

  it('#2840: a failed read of the teammate or the captain is db_error, not «not yours»', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: { message: 'boom' } }]);
    expect(await removeTeamMemberCore(NEW_CAPTAIN_ID, input)).toEqual({ ok: false, error: 'db_error' });
    adminMock = buildSupabaseMock([childRow(), { data: null, error: { message: 'boom' } }]);
    expect(await resendTeamInviteCore(NEW_CAPTAIN_ID, input)).toEqual({ ok: false, error: 'db_error' });
    expect(calls('game_players', 'delete')).toHaveLength(0);
    expect(calls('game_registration_requests', 'delete')).toHaveLength(0);
  });

  it('the current captain removes a teammate: request, then roster row, then a notice', async () => {
    adminMock = buildSupabaseMock([
      childRow(),
      captainRow(NEW_CAPTAIN_ID),
      CAPTAIN_SEAT,
      { data: [{ id: CHILD_REQUEST_ID }], error: null }, // request delete .select()
      { data: { team_number: 2 }, error: null }, // captain's roster row
      { data: null, error: null }, // game_players delete
    ]);
    expect(await removeTeamMemberCore(NEW_CAPTAIN_ID, input)).toEqual({ ok: true });
    expect(calls('game_players', 'delete')).toHaveLength(1);
    expect(calls('game_registration_requests', 'delete')).toHaveLength(1);
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: MATE_ID, kind: 'registration_rejected' }),
    );
  });

  it('a former captain manages nothing → not_found, no delete, no invite', async () => {
    adminMock = buildSupabaseMock([childRow(), captainRow(NEW_CAPTAIN_ID)]);
    expect(await removeTeamMemberCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'not_found' });
    expect(anyWrites()).toEqual([]);

    adminMock = buildSupabaseMock([childRow(), captainRow(NEW_CAPTAIN_ID)]);
    expect(await resendTeamInviteCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'not_found' });
    expect(notifyInvitedToTeamMock).not.toHaveBeenCalled();
  });

  it.each(['withdrawn', 'rejected'])('a captain whose request is %s manages nothing → not_found', async (status) => {
    adminMock = buildSupabaseMock([childRow(), captainRow(CAPTAIN_ID, status)]);
    expect(await removeTeamMemberCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'not_found' });
    adminMock = buildSupabaseMock([childRow(), captainRow(CAPTAIN_ID, status)]);
    expect(await resendTeamInviteCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'not_found' });
    expect(anyWrites()).toEqual([]);
  });

  // #3192: a rejection in a game stands, so the row that says so stays.
  it.each([
    ['the organiser', '44444444-4444-4444-8444-444444444444'],
    ['nobody named (the round started)', null],
  ])('a teammate turned down by %s cannot be removed → team_changed, nothing written', async (_label, by) => {
    adminMock = buildSupabaseMock([
      { data: { ...(childRow().data as object), status: 'rejected', decided_by_user_id: by }, error: null },
      captainRow(CAPTAIN_ID),
    ]);
    expect(await removeTeamMemberCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'team_changed' });
    expect(anyWrites()).toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('p17: removing a teammate deletes only the roster row on the captain\'s team number', async () => {
    // The teammate has not answered, and the organiser has since given them a
    // seat of their own on team 7. The captain's team is 2: that seat stays.
    adminMock = buildSupabaseMock([
      childRow('pending'),
      captainRow(CAPTAIN_ID),
      CAPTAIN_SEAT,
      { data: [{ id: CHILD_REQUEST_ID }], error: null },
      { data: { team_number: 2 }, error: null },
      { data: null, error: null }, // game_players delete (matches nothing on team 7)
    ]);
    expect(await removeTeamMemberCore(CAPTAIN_ID, input)).toEqual({ ok: true });
    expect(filtersAfter('game_players', 'delete')).toEqual([
      ['game_id', GAME_ID],
      ['user_id', MATE_ID],
      ['team_number', 2],
    ]);
    expect(filtersAfter('game_registration_requests', 'delete')).toEqual([
      ['id', CHILD_REQUEST_ID],
      ['team_request_id', CAPTAIN_REQUEST_ID],
      // #3192: as it was read, so a rejection in the meantime stays.
      ['status', 'pending'],
    ]);
  });

  it('#3192: a teammate who said no and was seated by the organiser → team_changed, nothing removed', async () => {
    adminMock = buildSupabaseMock([
      { data: { ...(childRow().data as object), status: 'rejected', decided_by_user_id: MATE_ID }, error: null },
      captainRow(CAPTAIN_ID),
    ]);
    expect(await removeTeamMemberCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'team_changed' });
    expect(calls('game_registration_requests', 'delete')).toEqual([]);
    expect(calls('game_players', 'delete')).toEqual([]);
  });

  it('p17: a captain without a team number (manual approval) touches no roster row', async () => {
    adminMock = buildSupabaseMock([
      childRow(),
      captainRow(CAPTAIN_ID, 'pending'),
      { data: [{ id: CHILD_REQUEST_ID }], error: null },
      { data: null, error: null }, // no roster row for the captain
    ]);
    expect(await removeTeamMemberCore(CAPTAIN_ID, input)).toEqual({ ok: true });
    expect(calls('game_players', 'delete')).toEqual([]);
  });

  it('#3192: the teammate answered in the meantime → team_changed, the seat stays, no notice', async () => {
    adminMock = buildSupabaseMock([
      childRow('pending'),
      captainRow(CAPTAIN_ID),
      CAPTAIN_SEAT,
      { data: [], error: null }, // the request is not pending any more
    ]);
    expect(await removeTeamMemberCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'team_changed' });
    expect(calls('game_players', 'delete')).toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('the request cannot be deleted → db_error, the seat stays', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([childRow(), captainRow(CAPTAIN_ID), CAPTAIN_SEAT, { data: null, error: DB_ERR }]);
    expect(await removeTeamMemberCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'db_error' });
    expect(calls('game_players', 'delete')).toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it.each([
    ['remove', removeTeamMemberCore],
    ['resend', resendTeamInviteCore],
  ] as const)('p17: %s on a started round → game_locked, nothing written or sent', async (_label, core) => {
    getGameByShortIdMock.mockResolvedValue(makeGame({ status: 'active' }));
    adminMock = buildSupabaseMock([childRow(), captainRow(CAPTAIN_ID)]);
    expect(await core(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'game_locked' });
    expect(anyWrites()).toEqual([]);
    expect(notifyInvitedToTeamMock).not.toHaveBeenCalled();
  });

  it.each([
    ['remove', removeTeamMemberCore],
    ['resend', resendTeamInviteCore],
  ] as const)('p17: %s past the deadline → signup_closed, nothing written or sent', async (_label, core) => {
    getGameByShortIdMock.mockResolvedValue(makeGame({ signup_deadline: '2026-01-01T00:00:00Z' }));
    adminMock = buildSupabaseMock([childRow(), captainRow(CAPTAIN_ID)]);
    expect(await core(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'signup_closed' });
    expect(anyWrites()).toEqual([]);
    expect(notifyInvitedToTeamMock).not.toHaveBeenCalled();
  });

  it('#2223: the roster row cannot be deleted → db_error, the request is put back as it was', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const whole = { id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'approved', message: 'hei', created_at: '2026-12-01T10:00:00Z' };
    adminMock = buildSupabaseMock([
      childRow(),
      captainRow(CAPTAIN_ID),
      CAPTAIN_SEAT,
      { data: [whole], error: null }, // the request delete returns the whole row
      { data: { team_number: 2 }, error: null },
      { data: null, error: DB_ERR },
      { data: [{ id: CHILD_REQUEST_ID }], error: null }, // put back
    ]);
    expect(await removeTeamMemberCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'db_error' });
    expect(calls('game_registration_requests', 'insert').map((c) => c.args[0])).toEqual([whole]);
    // Every column comes back from the delete, or the put-back would lose some.
    const del = adminMock.__fromCalls.findIndex((c) => c.method === 'delete');
    expect(adminMock.__fromCalls.slice(del).find((c) => c.method === 'select')?.args).toEqual(['*']);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it.each([
    ['fails', { data: null, error: DB_ERR }],
    ['writes no row', { data: [], error: null }],
  ])('#3192: the put-back %s → db_error, and the log says which request', async (_label, putBack) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      childRow(),
      captainRow(CAPTAIN_ID),
      CAPTAIN_SEAT,
      { data: [{ id: CHILD_REQUEST_ID }], error: null },
      { data: { team_number: 2 }, error: null },
      { data: null, error: DB_ERR },
      putBack,
    ]);
    expect(await removeTeamMemberCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'db_error' });
    expect(errorSpy).toHaveBeenCalledWith(
      '[removeTeamMember] request not put back',
      expect.objectContaining({ requestId: CHILD_REQUEST_ID }),
    );
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('resend: the captain nudges the teammate with the team name', async () => {
    adminMock = buildSupabaseMock([childRow('pending'), captainRow(CAPTAIN_ID), CAPTAIN_DISPLAY]);
    expect(await resendTeamInviteCore(CAPTAIN_ID, input)).toEqual({ ok: true });
    expect(notifyInvitedToTeamMock).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserId: MATE_ID, teamRequestId: CAPTAIN_REQUEST_ID, teamName: 'Bjørka' }),
    );
  });

  it.each(['approved', 'rejected', 'withdrawn'])('#3192: resend to a teammate who is %s → team_changed, nothing sent', async (status) => {
    adminMock = buildSupabaseMock([childRow(status), captainRow(CAPTAIN_ID)]);
    expect(await resendTeamInviteCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'team_changed' });
    expect(notifyInvitedToTeamMock).not.toHaveBeenCalled();
  });

  it.each([
    ['remove', removeTeamMemberCore],
    ['resend', resendTeamInviteCore],
  ] as const)('#2445: %s on a draft → not_found, nothing sent', async (_label, core) => {
    getGameByShortIdMock.mockResolvedValue(makeGame({ status: 'draft' }));
    adminMock = buildSupabaseMock([childRow(), captainRow(CAPTAIN_ID)]);
    expect(await core(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'not_found' });
    expect(anyWrites()).toEqual([]);
    expect(notifyInvitedToTeamMock).not.toHaveBeenCalled();
  });
});

describe('transferCaptaincyCore (#2358)', () => {
  const NEW_CAPTAIN_REQUEST = '99999999-9999-4999-8999-999999999999';
  const input = { shortId: SHORT_ID, requestId: NEW_CAPTAIN_REQUEST };

  it('sends the caller as the actor, and empties the cache on ok', async () => {
    adminMock = buildSupabaseMock([], { transfer_team_captaincy: { outcome: 'ok' } });
    expect(await transferCaptaincyCore(CAPTAIN_ID, input)).toEqual({ ok: true });
    expect(adminMock.__rpcCalls).toEqual([
      {
        name: 'transfer_team_captaincy',
        params: { p_game_id: GAME_ID, p_actor_user_id: CAPTAIN_ID, p_new_captain_request_id: NEW_CAPTAIN_REQUEST },
      },
    ]);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it.each([
    ['not_approved', 'not_approved'],
    ['new_captain_is_guest', 'captain_is_guest'],
    ['game_locked', 'game_locked'],
    ['not_allowed', 'not_found'],
    ['not_a_teammate', 'not_found'],
    ['game_not_found', 'not_found'],
    ['noe_ukjent', 'db_error'],
  ])('outcome %s → %s, no cache expiry', async (outcome, error) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([], { transfer_team_captaincy: { outcome } });
    expect(await transferCaptaincyCore(CAPTAIN_ID, input)).toEqual({ ok: false, error });
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a started round', { status: 'active' }, 'game_locked'],
    ['past the deadline', { signup_deadline: '2026-01-01T00:00:00Z' }, 'signup_closed'],
    ['signups closed by hand', { signups_closed_at: '2026-01-01T00:00:00Z' }, 'signup_closed'],
  ])('p17: %s → %s, no RPC', async (_label, over, error) => {
    getGameByShortIdMock.mockResolvedValue(makeGame(over));
    adminMock = buildSupabaseMock([], { transfer_team_captaincy: { outcome: 'ok' } });
    expect(await transferCaptaincyCore(CAPTAIN_ID, input)).toEqual({ ok: false, error });
    expect(adminMock.__rpcCalls).toEqual([]);
  });

  it('an RPC error → db_error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([], {}, { rpcErrors: { transfer_team_captaincy: { message: 'boom' } } });
    expect(await transferCaptaincyCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'db_error' });
  });

  it('a request id that is not a uuid, or a draft → not_found, no RPC', async () => {
    expect(await transferCaptaincyCore(CAPTAIN_ID, { shortId: SHORT_ID, requestId: 'nope' })).toEqual({
      ok: false,
      error: 'not_found',
    });
    getGameByShortIdMock.mockResolvedValue(makeGame({ status: 'draft' }));
    expect(await transferCaptaincyCore(CAPTAIN_ID, input)).toEqual({ ok: false, error: 'not_found' });
    expect(adminMock.__rpcCalls).toEqual([]);
  });
});

describe('attachToCaptainTeamCore', () => {
  const INVITEE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const INVITEE_EMAIL = 'ny.spiller@example.com';
  const OTHER_CAPTAIN_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const OTHER_REQUEST_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  let userClient: ReturnType<typeof buildSupabaseMock>;

  const invitation = (invitedBy: string): QueryResult => ({
    data: { id: 'inv-1', email: INVITEE_EMAIL, game_id: GAME_ID, invited_by: invitedBy },
    error: null,
  });
  const ownEmail: QueryResult = { data: { email: INVITEE_EMAIL }, error: null };
  const captains = (...rows: Array<{ id: string; user_id: string; team_name: string; status: string }>): QueryResult => ({
    data: rows,
    error: null,
  });
  const ourCaptain = { id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, team_name: 'Lag A', status: 'approved' };

  function attach() {
    return attachToCaptainTeamCore(
      INVITEE_ID,
      { shortId: SHORT_ID, invitationId: 'inv-1' },
      { userClient: userClient as unknown as SupabaseClient<Database> },
    );
  }

  beforeEach(() => {
    userClient = buildSupabaseMock([]);
  });

  it("#2840: an e-mail invitation sent before the friends rule still attaches the invitee to that captain's team, without a friendship", async () => {
    // The invitee and the captain are not friends.
    readFriendIdsMock.mockResolvedValue([]);
    adminMock = buildSupabaseMock([
      PROFILE_OK,
      invitation(CAPTAIN_ID),
      ownEmail,
      captains(ourCaptain),
      { data: { id: 'child-1' }, error: null }, // child insert
      { data: { team_number: 2, flight_number: 2, withdrawn_at: null }, error: null }, // captain's roster row
      { data: null, error: null }, // game_players upsert
      { data: null, error: null }, // invitation accepted
    ]);

    expect(await attach()).toEqual({ ok: true });
    expect(readFriendIdsMock).not.toHaveBeenCalled();
    expect(calls('game_registration_requests', 'insert')[0]?.args[0]).toMatchObject({
      user_id: INVITEE_ID,
      team_request_id: CAPTAIN_REQUEST_ID,
      is_team_captain: false,
      status: 'approved',
    });
    expect(calls('game_players', 'upsert')[0]?.args[0]).toMatchObject({ user_id: INVITEE_ID, team_number: 2 });
    // befriend_inviter runs with the caller's own client, never the admin one.
    expect(userClient.__rpcCalls).toEqual([{ name: 'befriend_inviter', params: { p_inviter: CAPTAIN_ID } }]);
    expect(adminMock.__rpcCalls).toEqual([]);
  });

  it("#1343: picks the inviting captain's team even when another team is newer", async () => {
    getGameByShortIdMock.mockResolvedValue(makeGame({ registration_mode: 'manual_approval' }));
    adminMock = buildSupabaseMock([
      PROFILE_OK,
      invitation(CAPTAIN_ID),
      ownEmail,
      captains(
        { id: OTHER_REQUEST_ID, user_id: OTHER_CAPTAIN_ID, team_name: 'Lag Sist', status: 'pending' },
        { ...ourCaptain, status: 'pending' },
      ),
      { data: { id: 'child-1' }, error: null },
      { data: null, error: null },
    ]);
    expect(await attach()).toEqual({ ok: true });
    expect(calls('game_registration_requests', 'insert')[0]?.args[0]).toMatchObject({
      team_request_id: CAPTAIN_REQUEST_ID,
      team_name: 'Lag A',
      status: 'pending',
    });
    expect(calls('game_players', 'upsert')).toEqual([]);
  });

  it('#1343: the inviter is not a captain → team_unknown, nothing inserted', async () => {
    adminMock = buildSupabaseMock([
      PROFILE_OK,
      invitation(ORGANISER_ID),
      ownEmail,
      captains({ id: OTHER_REQUEST_ID, user_id: OTHER_CAPTAIN_ID, team_name: 'Lag Sist', status: 'pending' }),
      { data: [], error: null }, // the inviter-teams map: nothing
    ]);
    expect(await attach()).toEqual({ ok: false, error: 'team_unknown' });
    expect(anyWrites()).toEqual([]);
  });

  it('#1437: the invitation read enforces expiry (.gt on expires_at)', async () => {
    adminMock = buildSupabaseMock([PROFILE_OK, { data: null, error: null }]);
    expect(await attach()).toEqual({ ok: false, error: 'not_found' });
    const expiry = adminMock.__fromCalls.find(
      (c) => c.table === 'invitations' && c.method === 'gt' && c.args[0] === 'expires_at',
    );
    expect(expiry).toBeDefined();
  });

  it("an invitation for another address → not_found, nothing written", async () => {
    adminMock = buildSupabaseMock([PROFILE_OK, invitation(CAPTAIN_ID), { data: { email: 'annen@example.com' }, error: null }]);
    expect(await attach()).toEqual({ ok: false, error: 'not_found' });
    expect(anyWrites()).toEqual([]);
  });

  it("#2358: the inviter handed on the captaincy → the team under the new captain", async () => {
    adminMock = buildSupabaseMock([
      PROFILE_OK,
      invitation(CAPTAIN_ID),
      ownEmail,
      captains({ id: OTHER_REQUEST_ID, user_id: OTHER_CAPTAIN_ID, team_name: 'Bjørka', status: 'approved' }),
      { data: [{ user_id: CAPTAIN_ID, team_request_id: OTHER_REQUEST_ID }], error: null },
      { data: { id: 'child-1' }, error: null },
      { data: { team_number: 3 }, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    expect(await attach()).toEqual({ ok: true });
    expect(calls('game_registration_requests', 'insert')[0]?.args[0]).toMatchObject({
      team_request_id: OTHER_REQUEST_ID,
      team_name: 'Bjørka',
    });
    expect(calls('game_players', 'upsert')[0]?.args[0]).toMatchObject({ team_number: 3 });
  });

  it("best ball: the invitee gets the captain's flight (#2290)", async () => {
    getGameByShortIdMock.mockResolvedValue(
      makeGame({ game_mode: 'best_ball', mode_config: { kind: 'best_ball', team_size: 2, teams_count: 4 } }),
    );
    adminMock = buildSupabaseMock([
      PROFILE_OK,
      invitation(CAPTAIN_ID),
      ownEmail,
      captains(ourCaptain),
      { data: { id: 'child-1' }, error: null },
      { data: { team_number: 2, flight_number: 1, withdrawn_at: null }, error: null },
      { data: null, error: null },
      { data: null, error: null },
    ]);
    expect(await attach()).toEqual({ ok: true });
    expect(calls('game_players', 'upsert')[0]?.args[0]).toMatchObject({ team_number: 2, flight_number: 1 });
  });

  it('an approved captain without a team number → no game_players row', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      PROFILE_OK,
      invitation(CAPTAIN_ID),
      ownEmail,
      captains(ourCaptain),
      { data: { id: 'child-1' }, error: null },
      { data: { team_number: null }, error: null },
      { data: null, error: null },
    ]);
    expect(await attach()).toEqual({ ok: true });
    expect(calls('game_players', 'upsert')).toEqual([]);
  });

  it.each([
    ["the captain's roster row cannot be read", [{ data: null, error: DB_ERR }]],
    ['the roster row cannot be written', [{ data: { team_number: 1 }, error: null }, { data: null, error: DB_ERR }]],
  ])('#2223: %s → db_error, the request rolled back, invitation kept', async (_label, steps) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      PROFILE_OK,
      invitation(CAPTAIN_ID),
      ownEmail,
      captains(ourCaptain),
      { data: { id: CHILD_REQUEST_ID }, error: null },
      ...(steps as QueryResult[]),
      { data: [{ id: CHILD_REQUEST_ID }], error: null }, // rollback .select('id')
    ]);
    expect(await attach()).toEqual({ ok: false, error: 'db_error' });
    expect(filtersAfter('game_registration_requests', 'delete')).toEqual([['id', CHILD_REQUEST_ID]]);
    expect(calls('invitations', 'update')).toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
    expect(userClient.__rpcCalls).toEqual([]);
  });

  it.each([
    ['#543 closed signups', { signups_closed_at: '2026-06-11T10:00:00Z' }, 'signup_closed'],
    ['#2445 draft', { status: 'draft' }, 'not_found'],
  ] as const)('%s → %s, nothing written', async (_label, overrides, error) => {
    getGameByShortIdMock.mockResolvedValue(makeGame(overrides));
    adminMock = buildSupabaseMock([PROFILE_OK, invitation(CAPTAIN_ID), ownEmail, captains(ourCaptain)]);
    expect(await attach()).toEqual({ ok: false, error });
    expect(anyWrites()).toEqual([]);
  });

  const DUPLICATE: QueryResult = { data: null, error: { code: '23505', message: 'duplicate key' } };

  it.each([
    ['on this team, from another tab', { status: 'approved', team_request_id: CAPTAIN_REQUEST_ID }, { ok: true }],
    ['waiting on this team', { status: 'pending', team_request_id: CAPTAIN_REQUEST_ID }, { ok: true }],
    ['said no', { status: 'rejected', team_request_id: CAPTAIN_REQUEST_ID }, { ok: false, error: 'team_changed' }],
    ['the team was withdrawn', { status: 'withdrawn', team_request_id: CAPTAIN_REQUEST_ID }, { ok: false, error: 'team_changed' }],
    ['on another team', { status: 'approved', team_request_id: OTHER_REQUEST_ID }, { ok: false, error: 'team_changed' }],
    ['a team of their own', { status: 'approved', team_request_id: null }, { ok: false, error: 'team_changed' }],
    ['the request is gone again', null, { ok: false, error: 'team_changed' }],
  ])('#3192: the player already has a request (%s): only a place on this team is a yes', async (_label, own, answer) => {
    adminMock = buildSupabaseMock([
      PROFILE_OK,
      invitation(CAPTAIN_ID),
      ownEmail,
      captains(ourCaptain),
      DUPLICATE,
      { data: own, error: null },
    ]);
    expect(await attach()).toEqual(answer);
    expect(calls('game_players', 'upsert')).toEqual([]);
    expect(calls('invitations', 'update')).toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('#3192: the request that is there cannot be read → db_error, never a yes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      PROFILE_OK,
      invitation(CAPTAIN_ID),
      ownEmail,
      captains(ourCaptain),
      DUPLICATE,
      { data: null, error: DB_ERR },
    ]);
    expect(await attach()).toEqual({ ok: false, error: 'db_error' });
  });

  it('profile not complete → profile_incomplete', async () => {
    adminMock = buildSupabaseMock([{ data: { profile_completed_at: null }, error: null }]);
    expect(await attach()).toEqual({ ok: false, error: 'profile_incomplete' });
    expect(anyWrites()).toEqual([]);
  });
});

describe('#2840: addTeamMemberCore — fill a free seat with a friend', () => {
  const activeCaptain = (status = 'approved'): QueryResult => ({
    data: { id: CAPTAIN_REQUEST_ID, status, team_name: 'Lag A' },
    error: null,
  });
  const team = (...rows: Array<{ id: string; user_id: string; status: string; decided_by_user_id?: string }>): QueryResult => ({
    data: rows,
    error: null,
  });
  const liveFriend: QueryResult = { data: [{ id: FRIEND_ID }], error: null };
  const notInRound: QueryResult[] = [
    { data: null, error: null }, // request for the friend in this game
  ];
  /** Seats of the captain and the teammates: none, so every live row holds one. */
  const noSeats: QueryResult = { data: [], error: null };
  /** `addTeammateRow`'s own check: no roster row for the friend (p17). */
  const notOnRoster: QueryResult = { data: null, error: null };

  function add(over: { friendId?: string; replaceRequestId?: string } = {}) {
    return addTeamMemberCore(CAPTAIN_ID, { shortId: SHORT_ID, friendId: FRIEND_ID, ...over });
  }

  it('open mode: the friend joins with the captain\'s status, team and flight, gets the invite', async () => {
    adminMock = buildSupabaseMock([
      activeCaptain(),
      team({ id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'approved' }),
      noSeats,
      liveFriend,
      ...notInRound,
      { data: { team_number: 4, flight_number: 4, withdrawn_at: null }, error: null }, // captain's roster row
      CAPTAIN_DISPLAY,
      notOnRoster,
      { data: null, error: null }, // child insert
      { data: [{ user_id: FRIEND_ID }], error: null }, // game_players upsert
    ]);

    expect(await add()).toEqual({ ok: true });
    expect(calls('game_registration_requests', 'insert')[0]?.args[0]).toMatchObject({
      user_id: FRIEND_ID,
      status: 'approved',
      team_request_id: CAPTAIN_REQUEST_ID,
      team_name: 'Lag A',
      is_team_captain: false,
    });
    expect(calls('game_players', 'upsert')[0]?.args[0]).toMatchObject({
      user_id: FRIEND_ID,
      team_number: 4,
      flight_number: 4,
    });
    expect(notifyInvitedToTeamMock).toHaveBeenCalledWith(
      expect.objectContaining({ recipientUserId: FRIEND_ID, teamRequestId: CAPTAIN_REQUEST_ID }),
    );
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it('a pending captain (manual approval): the friend waits as pending, no game_players row', async () => {
    getGameByShortIdMock.mockResolvedValue(makeGame({ registration_mode: 'manual_approval' }));
    adminMock = buildSupabaseMock([
      activeCaptain('pending'),
      team(),
      noSeats,
      liveFriend,
      ...notInRound,
      CAPTAIN_DISPLAY,
      notOnRoster,
      { data: null, error: null }, // child insert
    ]);
    expect(await add()).toEqual({ ok: true });
    expect(calls('game_registration_requests', 'insert')[0]?.args[0]).toMatchObject({ status: 'pending' });
    expect(adminMock.__fromCalls.filter((c) => c.table === 'game_players' && c.method === 'upsert')).toEqual([]);
  });

  it('not a friend → teammate_not_friend, nothing written', async () => {
    readFriendIdsMock.mockResolvedValue([MATE_ID]);
    adminMock = buildSupabaseMock([activeCaptain(), team(), noSeats, liveFriend, ...notInRound]);
    expect(await add()).toEqual({ ok: false, error: 'teammate_not_friend' });
    expect(anyWrites()).toEqual([]);
    expect(notifyInvitedToTeamMock).not.toHaveBeenCalled();
  });

  it('the friend read fails → db_error, nothing written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    readFriendIdsMock.mockRejectedValue(new Error('boom'));
    adminMock = buildSupabaseMock([activeCaptain(), team(), noSeats]);
    expect(await add()).toEqual({ ok: false, error: 'db_error' });
    expect(anyWrites()).toEqual([]);
  });

  it('the caller is not a captain in this game → not_found, nothing written', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: null }]);
    expect(await add()).toEqual({ ok: false, error: 'not_found' });
    expect(anyWrites()).toEqual([]);
  });

  it.each(['withdrawn', 'rejected'])('a %s captain → not_found', async (status) => {
    adminMock = buildSupabaseMock([activeCaptain(status)]);
    expect(await add()).toEqual({ ok: false, error: 'not_found' });
    expect(anyWrites()).toEqual([]);
  });

  it.each([
    ['an active game', { status: 'active' }, 'game_locked'],
    ['closed signups', { signups_closed_at: '2026-06-11T10:00:00Z' }, 'signup_closed'],
  ] as const)('%s → %s', async (_label, overrides, error) => {
    getGameByShortIdMock.mockResolvedValue(makeGame(overrides));
    adminMock = buildSupabaseMock([activeCaptain()]);
    expect(await add()).toEqual({ ok: false, error });
    expect(anyWrites()).toEqual([]);
  });

  it('#2445: a draft → not_found', async () => {
    getGameByShortIdMock.mockResolvedValue(makeGame({ status: 'draft' }));
    expect(await add()).toEqual({ ok: false, error: 'not_found' });
    expect(adminMock.__fromCalls).toEqual([]);
  });

  it('every seat taken (pending or approved) → team_full, nothing written', async () => {
    adminMock = buildSupabaseMock([
      activeCaptain(),
      team(
        { id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'approved' },
        { id: OLD_REQUEST_ID, user_id: 'x', status: 'pending' },
      ),
      noSeats,
    ]);
    expect(await add()).toEqual({ ok: false, error: 'team_full' });
    expect(anyWrites()).toEqual([]);
    expect(readFriendIdsMock).not.toHaveBeenCalled();
  });

  it('audit 2026-11-20: an old invitation for someone seated on another team holds no seat', async () => {
    adminMock = buildSupabaseMock([
      activeCaptain(),
      team(
        { id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'approved' },
        { id: OLD_REQUEST_ID, user_id: SECOND_FRIEND_SEAT_ID, status: 'approved' },
      ),
      // The captain on team 4, the old invitee placed on team 7 by the organiser.
      {
        data: [
          { user_id: CAPTAIN_ID, team_number: 4 },
          { user_id: MATE_ID, team_number: 4 },
          { user_id: SECOND_FRIEND_SEAT_ID, team_number: 7 },
        ],
        error: null,
      },
      liveFriend,
      ...notInRound,
      { data: { team_number: 4, flight_number: 4, withdrawn_at: null }, error: null }, // captain's roster row
      CAPTAIN_DISPLAY,
      notOnRoster,
      { data: null, error: null }, // child insert
      { data: [{ user_id: FRIEND_ID }], error: null }, // game_players upsert
    ]);
    expect(await add()).toEqual({ ok: true });
  });

  // #3192: a seat on the captain's team number is a seat on the team, whatever
  // the request says. The organiser gave it by hand.
  it.each([
    ['a teammate who was turned down', [{ id: OLD_REQUEST_ID, user_id: SECOND_FRIEND_SEAT_ID, status: 'rejected', decided_by_user_id: 'organiser' }]],
    ['a player without a request to the team', []],
  ])('%s, seated on the team by the organiser, holds a seat → team_full', async (_label, extra) => {
    adminMock = buildSupabaseMock([
      activeCaptain(),
      team({ id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'approved' }, ...extra),
      {
        data: [
          { user_id: CAPTAIN_ID, team_number: 4, withdrawn_at: null },
          { user_id: MATE_ID, team_number: 4, withdrawn_at: null },
          { user_id: SECOND_FRIEND_SEAT_ID, team_number: 4, withdrawn_at: null },
        ],
        error: null,
      },
    ]);
    expect(await add()).toEqual({ ok: false, error: 'team_full' });
    expect(anyWrites()).toEqual([]);
  });

  it('audit 2026-11-20: the seat read fails → db_error, nothing written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      activeCaptain(),
      team({ id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'approved' }),
      { data: null, error: DB_ERR },
    ]);
    expect(await add()).toEqual({ ok: false, error: 'db_error' });
    expect(anyWrites()).toEqual([]);
  });

  it('a friend already in the round → already_registered, nothing written', async () => {
    adminMock = buildSupabaseMock([
      activeCaptain(),
      team(),
      noSeats,
      liveFriend,
      ...notInRound,
      { data: { team_number: 4, flight_number: 4, withdrawn_at: null }, error: null },
      CAPTAIN_DISPLAY,
      { data: { user_id: FRIEND_ID }, error: null }, // the organiser put them on the roster
    ]);
    expect(await add()).toEqual({ ok: false, error: 'already_registered' });
    expect(anyWrites()).toEqual([]);
  });

  // #3192: one answer for every request without a place in the round, so it does not say which it is.
  it.each([
    ['waits for the organiser', { status: 'pending' }, null, 'friend_unavailable'],
    ['was turned down', { status: 'rejected' }, null, 'friend_unavailable'],
    ['was withdrawn', { status: 'withdrawn' }, null, 'friend_unavailable'],
    ['was approved, and the player has a place', { status: 'approved' }, { user_id: FRIEND_ID }, 'already_registered'],
  ])('a friend whose request %s → %o, place %o → %s, nothing written', async (_label, request, seat, error) => {
    adminMock = buildSupabaseMock([
      activeCaptain(),
      team(),
      noSeats,
      liveFriend,
      { data: { id: 'their-request', ...request }, error: null },
      { data: seat, error: null },
    ]);
    expect(await add()).toEqual({ ok: false, error });
    expect(anyWrites()).toEqual([]);
  });

  it('the roster row cannot be written → db_error, the child row deleted again, no invite', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      activeCaptain(),
      team(),
      noSeats,
      liveFriend,
      ...notInRound,
      { data: { team_number: 4, flight_number: 4, withdrawn_at: null }, error: null },
      CAPTAIN_DISPLAY,
      notOnRoster,
      { data: null, error: null }, // child insert
      { data: null, error: DB_ERR }, // upsert fails
      { data: [{ id: 'new-child' }], error: null }, // rollback .select('id')
    ]);
    expect(await add()).toEqual({ ok: false, error: 'db_error' });
    expect(filtersAfter('game_registration_requests', 'delete')).toEqual([
      ['team_request_id', CAPTAIN_REQUEST_ID],
      ['user_id', FRIEND_ID],
    ]);
    expect(notifyInvitedToTeamMock).not.toHaveBeenCalled();
  });

  it('replace: a teammate who said no is swapped — the declined row frees its seat and is deleted after the new write', async () => {
    adminMock = buildSupabaseMock([
      activeCaptain(),
      // Team of 3: one approved, one rejected. The rejected row holds no seat.
      team(
        { id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'approved' },
        { id: OLD_REQUEST_ID, user_id: 'gone', status: 'rejected', decided_by_user_id: 'gone' },
      ),
      noSeats,
      liveFriend,
      ...notInRound,
      { data: { team_number: 4, flight_number: 4, withdrawn_at: null }, error: null },
      CAPTAIN_DISPLAY,
      notOnRoster,
      { data: null, error: null }, // child insert
      { data: [{ user_id: FRIEND_ID }], error: null }, // upsert
      { data: [{ id: OLD_REQUEST_ID }], error: null }, // old row delete .select('id')
    ]);
    expect(await add({ replaceRequestId: OLD_REQUEST_ID })).toEqual({ ok: true, replaced: true });
    const order = adminMock.__fromCalls
      .filter((c) => ['insert', 'upsert', 'delete'].includes(c.method))
      .map((c) => `${c.table}.${c.method}`);
    expect(order).toEqual([
      'game_registration_requests.insert',
      'game_players.upsert',
      'game_registration_requests.delete',
    ]);
    expect(filtersAfter('game_registration_requests', 'delete')).toEqual([
      ['id', OLD_REQUEST_ID],
      ['team_request_id', CAPTAIN_REQUEST_ID],
    ]);
  });

  it('#3192: replacing a teammate the organiser turned down adds the friend and keeps the rejection', async () => {
    adminMock = buildSupabaseMock([
      activeCaptain(),
      team({ id: OLD_REQUEST_ID, user_id: 'gone', status: 'rejected', decided_by_user_id: 'organiser' }),
      noSeats,
      liveFriend,
      ...notInRound,
      { data: { team_number: 4, flight_number: 4, withdrawn_at: null }, error: null },
      CAPTAIN_DISPLAY,
      notOnRoster,
      { data: null, error: null }, // child insert
      { data: [{ user_id: FRIEND_ID }], error: null }, // upsert
    ]);
    expect(await add({ replaceRequestId: OLD_REQUEST_ID })).toEqual({ ok: true, replaced: false });
    expect(calls('game_registration_requests', 'insert')).toHaveLength(1);
    expect(calls('game_registration_requests', 'delete')).toEqual([]);
  });

  it('replace: the old row delete matches 0 rows → ok, replaced false (said out loud)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminMock = buildSupabaseMock([
      activeCaptain('pending'),
      team({ id: OLD_REQUEST_ID, user_id: 'gone', status: 'withdrawn' }),
      noSeats,
      liveFriend,
      ...notInRound,
      CAPTAIN_DISPLAY,
      notOnRoster,
      { data: null, error: null }, // child insert
      { data: [], error: null }, // old row delete: 0 rows
    ]);
    expect(await add({ replaceRequestId: OLD_REQUEST_ID })).toEqual({ ok: true, replaced: false });
  });

  it.each([
    ['not on the team', team({ id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'approved' })],
    ['still active', team({ id: OLD_REQUEST_ID, user_id: MATE_ID, status: 'approved' })],
  ])('replace with a row %s → not_found, nothing written', async (_label, children) => {
    adminMock = buildSupabaseMock([activeCaptain(), children]);
    expect(await add({ replaceRequestId: OLD_REQUEST_ID })).toEqual({ ok: false, error: 'not_found' });
    expect(anyWrites()).toEqual([]);
  });
});

describe('loadTeamDashboard', () => {
  const myRow = (over: Record<string, unknown>): QueryResult => ({
    data: {
      id: CAPTAIN_REQUEST_ID,
      user_id: CAPTAIN_ID,
      status: 'approved',
      is_team_captain: true,
      team_name: 'Lag A',
      team_request_id: null,
      ...over,
    },
    error: null,
  });

  it('#2445: a draft or a missing game → not_found', async () => {
    getGameByShortIdMock.mockResolvedValue(makeGame({ status: 'draft' }));
    expect(await loadTeamDashboard(SHORT_ID, CAPTAIN_ID)).toEqual({ kind: 'not_found' });
    getGameByShortIdMock.mockResolvedValue(null);
    expect(await loadTeamDashboard(SHORT_ID, CAPTAIN_ID)).toEqual({ kind: 'not_found' });
  });

  it('#2840: a failed read throws instead of reading as «no team»', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: { message: 'boom' } }]);
    await expect(loadTeamDashboard(SHORT_ID, CAPTAIN_ID)).rejects.toThrow();

    adminMock = buildSupabaseMock([myRow({}), { data: null, error: { message: 'boom' } }]);
    await expect(loadTeamDashboard(SHORT_ID, CAPTAIN_ID)).rejects.toThrow();
  });

  it('the captain sees the team; a nameless teammate shows masked, an unknown user reads as a guest', async () => {
    adminMock = buildSupabaseMock([
      myRow({}),
      {
        data: [
          { id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, status: 'approved', is_team_captain: true, team_name: 'Lag A', team_request_id: null },
          { id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'pending', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID },
          { id: OLD_REQUEST_ID, user_id: FRIEND_ID, status: 'approved', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID },
        ],
        error: null,
      },
      // Seats: the captain and the friend on team 1, the pending mate has none.
      {
        data: [
          { user_id: CAPTAIN_ID, team_number: 1, withdrawn_at: null },
          { user_id: FRIEND_ID, team_number: 1, withdrawn_at: null },
        ],
        error: null,
      },
      {
        data: [
          { id: CAPTAIN_ID, name: 'Kari Kaptein', email: 'kari@example.com', nickname: null, is_guest: false },
          { id: MATE_ID, name: null, email: 'mate@example.com', nickname: null, is_guest: false },
        ],
        error: null,
      },
    ]);

    const view = await loadTeamDashboard(SHORT_ID, CAPTAIN_ID);

    expect(view).toMatchObject({
      kind: 'captain',
      myRowId: CAPTAIN_REQUEST_ID,
      myStatus: 'approved',
      teamName: 'Lag A',
      // #2840: the team size and tee-off, for the app's free seats and its line under the title.
      game: {
        id: GAME_ID,
        joinEffect: 'instant',
        signupsClosed: false,
        courseName: 'Bjaavann',
        teamSize: 3,
        teeOffAt: '2026-06-12T15:30:00Z',
      },
      captain: { requestId: CAPTAIN_REQUEST_ID, userId: CAPTAIN_ID, displayName: 'Kari Kaptein' },
    });
    if (view.kind !== 'captain') return;
    expect(view.members).toEqual([
      expect.objectContaining({ userId: MATE_ID, status: 'pending', isGuest: false }),
      expect.objectContaining({ userId: FRIEND_ID, displayName: null, isGuest: true }),
    ]);
    // #3192: an approved teammate on the roster has a seat; the waiting one has not.
    expect(view.members.map((m) => m.hasSeat)).toEqual([undefined, true]);
    // #2207: never the full address.
    expect(view.members[0]?.displayName).not.toContain('mate@example.com');
    expect(view.members[0]?.displayName).toBeTruthy();
  });

  it.each([
    ['the organiser put the friend on another team', [{ user_id: CAPTAIN_ID, team_number: 1 }, { user_id: FRIEND_ID, team_number: 2 }]],
    ['the friend has a seat of their own and the team has none yet', [{ user_id: FRIEND_ID, team_number: null }]],
  ])('audit 2026-11-20: an old invitation does not show a member placed elsewhere (%s)', async (_label, seats) => {
    // A captain without a seat waits for the organiser: the team has none yet.
    const status = seats.some((seat) => seat.user_id === CAPTAIN_ID) ? 'approved' : 'pending';
    adminMock = buildSupabaseMock([
      myRow({}),
      {
        data: [
          { id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, status, is_team_captain: true, team_name: 'Lag A', team_request_id: null },
          { id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'pending', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID },
          { id: OLD_REQUEST_ID, user_id: FRIEND_ID, status: 'approved', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID },
        ],
        error: null,
      },
      { data: seats, error: null },
      { data: [], error: null },
    ]);

    const view = await loadTeamDashboard(SHORT_ID, CAPTAIN_ID);
    if (view.kind !== 'captain') throw new Error(`expected captain, got ${view.kind}`);
    expect(view.members.map((m) => m.userId)).toEqual([MATE_ID]);
  });

  it('#3192: marks the teammate somebody else turned down, not the one who said no', async () => {
    const row = { status: 'rejected', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID };
    adminMock = buildSupabaseMock([
      myRow({}),
      {
        data: [
          { id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, status: 'approved', is_team_captain: true, team_name: 'Lag A', team_request_id: null, decided_by_user_id: null },
          { ...row, id: CHILD_REQUEST_ID, user_id: MATE_ID, decided_by_user_id: MATE_ID },
          { ...row, id: OLD_REQUEST_ID, user_id: FRIEND_ID, decided_by_user_id: 'organiser' },
        ],
        error: null,
      },
      { data: [], error: null },
      { data: [], error: null },
    ]);
    const view = await loadTeamDashboard(SHORT_ID, CAPTAIN_ID);
    if (view.kind !== 'captain') throw new Error(`expected captain, got ${view.kind}`);
    expect(view.members.map((m) => [m.userId, m.turnedDown])).toEqual([[MATE_ID, undefined], [FRIEND_ID, true]]);
    // Nobody is on the roster in this round.
    expect(view.members.map((m) => m.hasSeat)).toEqual([undefined, undefined]);
  });

  it('#3192: says who closed a request: the player, the organiser, or nobody named', async () => {
    const row = { is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID };
    adminMock = buildSupabaseMock([
      myRow({ status: 'rejected' }),
      {
        data: [
          { id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, status: 'rejected', is_team_captain: true, team_name: 'Lag A', team_request_id: null, decided_by_user_id: ORGANISER_ID },
          { ...row, id: 'r1', user_id: 'self-no', status: 'rejected', decided_by_user_id: 'self-no' },
          { ...row, id: 'r2', user_id: 'self-left', status: 'withdrawn', decided_by_user_id: 'self-left' },
          { ...row, id: 'r3', user_id: 'organiser-no', status: 'rejected', decided_by_user_id: ORGANISER_ID },
          { ...row, id: 'r4', user_id: 'captain-left', status: 'withdrawn', decided_by_user_id: CAPTAIN_ID },
          { ...row, id: 'r5', user_id: 'started', status: 'rejected', decided_by_user_id: null },
          { ...row, id: 'r6', user_id: 'yes', status: 'approved', decided_by_user_id: 'yes' },
        ],
        error: null,
      },
      { data: [], error: null },
      { data: [], error: null },
    ]);
    const view = await loadTeamDashboard(SHORT_ID, CAPTAIN_ID);
    if (view.kind !== 'captain') throw new Error(`expected captain, got ${view.kind}`);
    expect(view.captain?.closedBy).toBe('organiser');
    expect(Object.fromEntries(view.members.map((m) => [m.userId, m.closedBy]))).toEqual({
      'self-no': 'self',
      'self-left': 'self',
      'organiser-no': 'organiser',
      'captain-left': undefined,
      started: undefined,
      yes: undefined,
    });
  });

  const T1 = '2026-06-10T10:00:00Z';
  it.each([
    ['the organiser is the captain', CAPTAIN_ID, T1, 'organiser', 'organiser'],
    ['the organiser is the teammate', MATE_ID, T1, 'organiser', 'organiser'],
    ['the teammate said no before the organiser did', MATE_ID, '2026-06-09T10:00:00Z', 'organiser', 'self'],
  ])("#3192: a team turned down is the organiser's no: %s", async (_label, organiser, mateDecidedAt, captain, mate) => {
    const row = { status: 'rejected', team_name: 'Lag A', decided_by_user_id: organiser };
    adminMock = buildSupabaseMock([
      myRow({ status: 'rejected' }),
      {
        data: [
          { ...row, id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, is_team_captain: true, team_request_id: null, decided_at: T1 },
          { ...row, id: CHILD_REQUEST_ID, user_id: MATE_ID, is_team_captain: false, team_request_id: CAPTAIN_REQUEST_ID, decided_at: mateDecidedAt },
        ],
        error: null,
      },
      { data: [], error: null },
      { data: [], error: null },
    ]);
    const view = await loadTeamDashboard(SHORT_ID, CAPTAIN_ID);
    if (view.kind !== 'captain') throw new Error(`expected captain, got ${view.kind}`);
    expect(view.captain?.closedBy).toBe(captain);
    expect(view.members.map((m) => m.closedBy)).toEqual([mate]);
  });

  // The row reads as before, and two fields of their own say what the seats show.
  const onRoster = (user_id: string, team_number: number | null, withdrawn_at: string | null = null) => ({ user_id, team_number, withdrawn_at });
  const mateRow = (status: string) => ({ id: CHILD_REQUEST_ID, user_id: MATE_ID, status, is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID, decided_by_user_id: status === 'pending' ? null : MATE_ID, decided_at: null });
  const teamOf = (captainStatus: string, mateStatus: string): QueryResult => ({
    data: [
      { id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, status: captainStatus, is_team_captain: true, team_name: 'Lag A', team_request_id: null, decided_by_user_id: null, decided_at: null },
      mateRow(mateStatus),
    ],
    error: null,
  });
  const NOT_IN_ROUND = { notInRound: true };
  const OTHER_TEAM = { onOtherTeam: true, hasSeat: true };
  const SEATED = { hasSeat: true };

  it.each([
    ['approved, taken off the round', 'scheduled', 'approved', 'approved', [onRoster(CAPTAIN_ID, 1)], NOT_IN_ROUND],
    ['approved, taken off, after the start', 'active', 'approved', 'approved', [onRoster(CAPTAIN_ID, 1)], NOT_IN_ROUND],
    ['approved, taken off, and the captain withdrew after the start', 'active', 'approved', 'approved', [onRoster(CAPTAIN_ID, 1, T1)], NOT_IN_ROUND],
    ['approved, withdrew after the start', 'active', 'approved', 'approved', [onRoster(CAPTAIN_ID, 1), onRoster(MATE_ID, 1, T1)], {}],
    ['approved, the captain withdrew after the start', 'active', 'approved', 'approved', [onRoster(CAPTAIN_ID, 1, T1), onRoster(MATE_ID, 1)], SEATED],
    ['approved, withdrawn from the round', 'scheduled', 'approved', 'approved', [onRoster(CAPTAIN_ID, 1), onRoster(MATE_ID, 1, T1)], {}],
    ['approved, on the team', 'scheduled', 'approved', 'approved', [onRoster(CAPTAIN_ID, 1), onRoster(MATE_ID, 1)], SEATED],
    ['approved, the team waits for the organiser', 'scheduled', 'pending', 'approved', [], {}],
    ['approved, the captain has no team number yet', 'scheduled', 'approved', 'approved', [onRoster(CAPTAIN_ID, null)], {}],
    ['approved, moved to another team', 'scheduled', 'approved', 'approved', [onRoster(CAPTAIN_ID, 1), onRoster(MATE_ID, 2)], OTHER_TEAM],
    ['pending, seated on another team', 'scheduled', 'approved', 'pending', [onRoster(CAPTAIN_ID, 1), onRoster(MATE_ID, 2)], OTHER_TEAM],
    ['pending, seated while the team waits', 'scheduled', 'pending', 'pending', [onRoster(MATE_ID, 2)], OTHER_TEAM],
    ['approved, the captain is out of the round', 'scheduled', 'approved', 'approved', [onRoster(MATE_ID, 1)], SEATED],
    ['approved, the captain has withdrawn', 'scheduled', 'approved', 'approved', [onRoster(CAPTAIN_ID, 1, T1), onRoster(MATE_ID, 2)], SEATED],
    ['pending, no seat', 'scheduled', 'approved', 'pending', [onRoster(CAPTAIN_ID, 1)], {}],
  ])('#3192: a teammate %s', async (_label, game, captainStatus, mateStatus, seats, extra) => {
    getGameByShortIdMock.mockResolvedValue(makeGame({ status: game }));
    adminMock = buildSupabaseMock([myRow(mateRow(mateStatus)), teamOf(captainStatus, mateStatus), { data: seats, error: null }, { data: [], error: null }]);
    const view = await loadTeamDashboard(SHORT_ID, MATE_ID);
    if (view.kind !== 'member') throw new Error(`expected member, got ${view.kind}`);
    expect(view.myStatus).toBe(mateStatus);
    expect(view.members).toEqual([
      { requestId: CHILD_REQUEST_ID, userId: MATE_ID, displayName: null, status: mateStatus, isGuest: true, ...extra },
    ]);
  });

  it('#3192: a player seated on the team counts as on it, with a closed request or with none', async () => {
    adminMock = buildSupabaseMock([
      myRow({}),
      {
        data: [
          { id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, status: 'approved', is_team_captain: true, team_name: 'Lag A', team_request_id: null, decided_by_user_id: null },
          { id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'rejected', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID, decided_by_user_id: ORGANISER_ID },
        ],
        error: null,
      },
      {
        data: [
          { user_id: CAPTAIN_ID, team_number: 1, withdrawn_at: null },
          { user_id: MATE_ID, team_number: 1, withdrawn_at: null },
          { user_id: FRIEND_ID, team_number: 1, withdrawn_at: null },
          { user_id: ORGANISER_ID, team_number: 2, withdrawn_at: null },
          // Left the round after the start: no seat any more.
          { user_id: SECOND_FRIEND_SEAT_ID, team_number: 1, withdrawn_at: '2026-06-12T10:00:00Z' },
        ],
        error: null,
      },
      { data: [{ id: FRIEND_ID, name: 'Frida Venn', email: 'f@example.com', nickname: null, is_guest: false }], error: null },
    ]);
    const view = await loadTeamDashboard(SHORT_ID, CAPTAIN_ID);
    if (view.kind !== 'captain') throw new Error(`expected captain, got ${view.kind}`);
    expect(view.members.map((m) => [m.userId, m.status, m.seatOnly, m.turnedDown])).toEqual([
      [MATE_ID, 'approved', true, undefined],
      [FRIEND_ID, 'approved', true, undefined],
    ]);
    expect(view.members[1]?.displayName).toBe('Frida Venn');
    expect(view.members.map((m) => m.hasSeat)).toEqual([true, true]);
  });

  it('#3192: a teammate who was turned down still finds their own row', async () => {
    adminMock = buildSupabaseMock([
      myRow({ id: CHILD_REQUEST_ID, user_id: MATE_ID, is_team_captain: false, team_request_id: CAPTAIN_REQUEST_ID, status: 'rejected', decided_by_user_id: ORGANISER_ID }),
      {
        data: [
          { id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, status: 'approved', is_team_captain: true, team_name: 'Lag A', team_request_id: null, decided_by_user_id: null },
          { id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'rejected', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID, decided_by_user_id: ORGANISER_ID },
        ],
        error: null,
      },
      { data: [], error: null },
      { data: [], error: null },
    ]);
    const view = await loadTeamDashboard(SHORT_ID, MATE_ID);
    if (view.kind !== 'member') throw new Error(`expected member, got ${view.kind}`);
    expect(view.myStatus).toBe('rejected');
    expect(view.members).toEqual([expect.objectContaining({ requestId: CHILD_REQUEST_ID, status: 'rejected', turnedDown: true })]);
  });

  it('audit 2026-11-20: a failed seat read throws instead of showing everyone', async () => {
    adminMock = buildSupabaseMock([
      myRow({}),
      {
        data: [
          { id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, status: 'approved', is_team_captain: true, team_name: 'Lag A', team_request_id: null },
          { id: CHILD_REQUEST_ID, user_id: MATE_ID, status: 'pending', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID },
        ],
        error: null,
      },
      { data: null, error: { message: 'boom' } },
    ]);
    await expect(loadTeamDashboard(SHORT_ID, CAPTAIN_ID)).rejects.toThrow();
  });

  it('the team page game carries the round\'s zone (#3099)', async () => {
    getGameByShortIdMock.mockResolvedValue(
      makeGame({
        registration_mode: 'manual_approval',
        signups_closed_at: '2026-06-11T10:00:00Z',
        timezone: 'Asia/Dubai',
        mode_config: { kind: 'texas_scramble' },
      }),
    );
    adminMock = buildSupabaseMock([
      myRow({ id: CHILD_REQUEST_ID, user_id: MATE_ID, is_team_captain: false, team_request_id: CAPTAIN_REQUEST_ID, status: 'pending' }),
      { data: [], error: null },
      { data: [], error: null }, // seats
      { data: [], error: null },
    ]);
    expect(await loadTeamDashboard(SHORT_ID, MATE_ID)).toMatchObject({
      kind: 'member',
      game: { timezone: 'Asia/Dubai' },
    });
  });

  it('a teammate gets the member view of the captain\'s team', async () => {
    getGameByShortIdMock.mockResolvedValue(
      makeGame({
        registration_mode: 'manual_approval',
        signups_closed_at: '2026-06-11T10:00:00Z',
        scheduled_tee_off_at: null,
        mode_config: { kind: 'texas_scramble' },
      }),
    );
    adminMock = buildSupabaseMock([
      myRow({ id: CHILD_REQUEST_ID, user_id: MATE_ID, is_team_captain: false, team_request_id: CAPTAIN_REQUEST_ID, status: 'pending' }),
      { data: [], error: null },
      { data: [], error: null }, // seats
      { data: [], error: null },
    ]);
    expect(await loadTeamDashboard(SHORT_ID, MATE_ID)).toMatchObject({
      kind: 'member',
      myRowId: CHILD_REQUEST_ID,
      myStatus: 'pending',
      // #2840: no team size in the config, no tee-off: both null, never a guess.
      game: { joinEffect: 'approval', signupsClosed: true, teamSize: null, teeOffAt: null },
    });
  });

  it.each([
    ['open and before the deadline', {}, { signupsClosed: false, started: false }],
    ['past the deadline', { signup_deadline: '2026-01-01T00:00:00Z' }, { signupsClosed: true, started: false }],
    ['started', { status: 'active' }, { signupsClosed: true, started: true }],
    ['finished', { status: 'finished' }, { signupsClosed: true, started: true }],
  ])('p17: %s → the team can change only while open', async (_label, over, expected) => {
    getGameByShortIdMock.mockResolvedValue(makeGame(over));
    adminMock = buildSupabaseMock([myRow({ is_team_captain: false, team_request_id: null })]);
    const view = await loadTeamDashboard(SHORT_ID, CAPTAIN_ID);
    expect(view.kind !== 'not_found' && view.game).toMatchObject(expected);
  });

  it('a solo request → solo', async () => {
    adminMock = buildSupabaseMock([myRow({ is_team_captain: false, team_request_id: null })]);
    expect(await loadTeamDashboard(SHORT_ID, CAPTAIN_ID)).toMatchObject({ kind: 'solo' });
  });

  it('no row and no invitation → no_team', async () => {
    adminMock = buildSupabaseMock([{ data: null, error: null }, { data: { email: 'x@example.com' }, error: null }, { data: [], error: null }]);
    expect(await loadTeamDashboard(SHORT_ID, MATE_ID)).toMatchObject({ kind: 'no_team' });
  });

  it("an invitation from a captain → invited_unknown with the captain's team", async () => {
    adminMock = buildSupabaseMock([
      { data: null, error: null },
      { data: { email: 'mate@example.com' }, error: null },
      { data: [{ id: 'inv-1', email: 'mate@example.com', invited_by: CAPTAIN_ID }], error: null },
      { data: [{ id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, team_name: 'Lag A', status: 'approved' }], error: null },
      { data: [], error: null }, // inviter-teams map
      { data: { team_number: 1 }, error: null }, // the captain's seat
      CAPTAIN_DISPLAY,
    ]);
    expect(await loadTeamDashboard(SHORT_ID, MATE_ID)).toMatchObject({
      kind: 'invited_unknown',
      invitationId: 'inv-1',
      teamName: 'Lag A',
      captainName: 'Kaptein',
    });
  });

  it.each([
    ['approved, with a team number', 'approved', { team_number: 2 }, 'instant'],
    ['approved, without a team number', 'approved', { team_number: null }, 'approval'],
    ['approved, and taken off the round', 'approved', null, 'approval'],
    ['waiting for the organiser', 'pending', { team_number: 2 }, 'approval'],
  ] as const)('#3192: an old e-mail invitation says what a yes does (captain %s)', async (_label, status, seat, joinEffect) => {
    for (const registration_mode of ['open', 'manual_approval'] as const) {
      getGameByShortIdMock.mockResolvedValue(makeGame({ registration_mode }));
      adminMock = buildSupabaseMock([
        { data: null, error: null },
        { data: { email: 'mate@example.com' }, error: null },
        { data: [{ id: 'inv-1', email: 'mate@example.com', invited_by: CAPTAIN_ID }], error: null },
        { data: [{ id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, team_name: 'Lag A', status }], error: null },
        { data: [], error: null }, // inviter-teams map
        ...(status === 'approved' ? [{ data: seat, error: null }] : []),
        CAPTAIN_DISPLAY,
      ]);
      expect(await loadTeamDashboard(SHORT_ID, MATE_ID)).toMatchObject({ kind: 'invited_unknown', captainName: 'Kaptein', game: { joinEffect } });
    }
  });

  it('#1343: an invitation from the organiser → team_unknown (no captain at all → noCaptain)', async () => {
    adminMock = buildSupabaseMock([
      { data: null, error: null },
      { data: { email: 'mate@example.com' }, error: null },
      { data: [{ id: 'inv-1', email: 'mate@example.com', invited_by: ORGANISER_ID }], error: null },
      { data: [], error: null }, // no captains
    ]);
    expect(await loadTeamDashboard(SHORT_ID, MATE_ID)).toMatchObject({ kind: 'team_unknown', noCaptain: true });
  });
});

describe('onTeamPageVisit', () => {
  it('confirms the seat first, then marks the team varsler read', async () => {
    const order: string[] = [];
    confirmMock.mockImplementation(async () => {
      order.push('confirm');
    });
    markReadMock.mockImplementation(async () => {
      order.push('markRead');
    });
    await onTeamPageVisit(GAME_ID, MATE_ID);
    expect(confirmMock).toHaveBeenCalledWith({ gameId: GAME_ID, userId: MATE_ID });
    expect(markReadMock).toHaveBeenCalledWith({ userId: MATE_ID, surface: 'teamSignup', entityId: GAME_ID });
    expect(order).toEqual(['confirm', 'markRead']);
  });
});

// The organiser took a teammate who said yes off the round. The captain sees
// the row, removes it, and is then free to do what the row stood in the way of.
describe('#3192: a teammate the organiser took off the round', () => {
  const request = (over: TableRow): TableRow => ({
    game_id: GAME_ID, status: 'approved', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID,
    decided_at: null, users: { is_guest: false }, ...over,
  });
  const seat = (user_id: string): TableRow => ({ game_id: GAME_ID, user_id, team_number: 1, flight_number: 1, withdrawn_at: null, accepted_at: '2026-06-01T10:00:00Z' });
  const user = (id: string, name: string): TableRow => ({ id, name, nickname: null, email: `${name}@example.test`, is_guest: false, profile_completed_at: '2026-01-01T00:00:00Z', deleted_at: null });

  /** A team of two: the captain has a seat, the teammate said yes and has none. */
  function round() {
    const db = tableDouble({
      games: [{ ...makeGame(), tournament_id: null, league_round_id: null }],
      users: [user(CAPTAIN_ID, 'kaptein'), user(MATE_ID, 'ola'), user(FRIEND_ID, 'kari')],
      game_registration_requests: [
        request({ id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, is_team_captain: true, team_request_id: null, decided_by_user_id: CAPTAIN_ID }),
        request({ id: CHILD_REQUEST_ID, user_id: MATE_ID, decided_by_user_id: MATE_ID }),
      ],
      game_players: [seat(CAPTAIN_ID)],
    });
    adminMock = db as unknown as typeof adminMock;
    return db;
  }
  const add = () => addTeamMemberCore(CAPTAIN_ID, { shortId: SHORT_ID, friendId: FRIEND_ID });

  /** What the captain does on the page: opens it, and removes the one row there is. */
  async function removeTheRow() {
    const view = await loadTeamDashboard(SHORT_ID, CAPTAIN_ID);
    if (view.kind !== 'captain') throw new Error(`expected captain, got ${view.kind}`);
    const [row] = view.members;
    // The app builds that do not know `notInRound` read the rest: as it was.
    expect(row).toEqual({ requestId: CHILD_REQUEST_ID, userId: MATE_ID, displayName: 'ola', status: 'approved', isGuest: false, notInRound: true });
    expect(menuActions(row!, false)).toEqual(['remove']);
    expect(await removeTeamMemberCore(CAPTAIN_ID, { shortId: SHORT_ID, requestId: row!.requestId })).toEqual({ ok: true });
  }

  beforeEach(() => {
    getGameByShortIdMock.mockResolvedValue(makeGame({ mode_config: { kind: 'texas_scramble', team_size: 2, teams_count: 4, team_handicap_pct: 10 } }));
  });

  it('holds the seat until the captain removes the row, and then a friend can have it', async () => {
    const db = round();
    expect(await add()).toEqual({ ok: false, error: 'team_full' });
    await removeTheRow();
    expect(await add()).toEqual({ ok: true });
    expect(db.tables.game_players!.map((p) => [p.user_id, p.team_number])).toEqual([[CAPTAIN_ID, 1], [FRIEND_ID, 1]]);
  });

  it('keeps the captain in the round until the row is removed, and then the captain can withdraw', async () => {
    const db = round();
    expect(await withdrawSelf(GAME_ID, CAPTAIN_ID)).toEqual({ ok: false, error: 'captain_has_team' });
    await removeTheRow();
    expect(await withdrawSelf(GAME_ID, CAPTAIN_ID)).toEqual({ ok: true, kept: false });
    expect(db.tables.game_players).toEqual([]);
  });
});

describe('#3192: a teammate without a team is shown the way to a team of their own', () => {
  type Own = { status?: string; decided_by_user_id?: string | null; is_team_captain?: boolean; brought_by_user_id?: string };

  /** The captain withdrew the team, and the invitation went with it. */
  function round(own: Own = {}, over: { game?: Record<string, unknown>; seated?: true } = {}) {
    getGameByShortIdMock.mockResolvedValue(makeGame(over.game));
    const row = { game_id: GAME_ID, team_name: 'Lag A', status: 'withdrawn', decided_by_user_id: CAPTAIN_ID, decided_at: null, brought_by_user_id: null };
    const db = tableDouble({
      users: [],
      game_registration_requests: [
        { ...row, id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, is_team_captain: true, team_request_id: null },
        { ...row, id: CHILD_REQUEST_ID, user_id: MATE_ID, is_team_captain: false, team_request_id: CAPTAIN_REQUEST_ID, ...own },
      ],
      game_players: over.seated ? [{ game_id: GAME_ID, user_id: MATE_ID, team_number: 2, withdrawn_at: null }] : [],
    });
    adminMock = db as unknown as typeof adminMock;
  }
  async function offered(userId = MATE_ID) {
    const view = await loadTeamDashboard(SHORT_ID, userId);
    if (view.kind !== 'captain' && view.kind !== 'member') throw new Error(`expected a team, got ${view.kind}`);
    return view.canSignUpOwnTeam;
  }

  it.each<[string, Own, true | undefined]>([
    ['the captain withdrew the team', {}, true],
    ['their own no', { status: 'rejected', decided_by_user_id: MATE_ID }, true],
    ["the organiser's no", { status: 'rejected', decided_by_user_id: ORGANISER_ID }, undefined],
    ['closed at the start, nobody named', { status: 'rejected', decided_by_user_id: null }, undefined],
    ['a guest somebody brought', { brought_by_user_id: CAPTAIN_ID }, undefined],
    ['not answered yet', { status: 'pending', decided_by_user_id: null }, undefined],
  ])('%s: the page offers what the signup takes', async (_label, own, expected) => {
    round(own);
    expect(await offered()).toBe(expected);
    const signup = await openCaptainRequest({ gameId: GAME_ID, userId: MATE_ID, teamName: 'Lag B', status: 'pending' });
    expect(typeof signup === 'string').toBe(expected === undefined);
  });

  it('not the captain who withdrew it: the organiser adds them (#2358)', async () => {
    round();
    expect(await offered(CAPTAIN_ID)).toBeUndefined();
  });

  it.each<[string, Parameters<typeof round>[1]]>([
    ['after the start', { game: { status: 'active' } }],
    ['with signups closed', { game: { signups_closed_at: '2026-06-01T10:00:00Z' } }],
    ['on a round by invitation only', { game: { registration_mode: 'invite_only' } }],
    ['with a place in the round already', { seated: true }],
  ])('not %s', async (_label, over) => {
    round({}, over);
    expect(await offered()).toBeUndefined();
  });
});

describe('#3192: a captain the organiser took off the round', () => {
  const request = (over: TableRow): TableRow => ({
    game_id: GAME_ID, status: 'approved', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID, decided_by_user_id: null, decided_at: null, ...over,
  });
  /** A team of three: the teammate still has their seat, the captain has none. */
  function round(captain: TableRow = {}, over: { mate?: TableRow; seats?: [string, number][]; status?: string } = {}) {
    getGameByShortIdMock.mockResolvedValue(makeGame({ status: over.status ?? 'scheduled' }));
    const db = tableDouble({
      users: [{ id: FRIEND_ID, deleted_at: null, is_guest: false }],
      game_registration_requests: [
        request({ id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, is_team_captain: true, team_request_id: null, ...captain }),
        request({ id: CHILD_REQUEST_ID, user_id: MATE_ID, ...over.mate }),
      ],
      game_players: (over.seats ?? [[MATE_ID, 1]]).map(([user_id, team_number]) => ({
        game_id: GAME_ID, user_id, team_number, flight_number: 1, withdrawn_at: null,
      })),
    });
    adminMock = db as unknown as typeof adminMock;
    return db;
  }
  async function page(userId: string) {
    const view = await loadTeamDashboard(SHORT_ID, userId);
    if (view.kind !== 'captain' && view.kind !== 'member') throw new Error(`expected a team, got ${view.kind}`);
    return view;
  }

  it.each([CAPTAIN_ID, MATE_ID])('is told apart, and the teammate with a seat stays on the team, seen by %s', async (viewer) => {
    round();
    const view = await page(viewer);
    expect(view.captain).toMatchObject({ status: 'approved', notInRound: true });
    expect(view.members).toEqual([expect.objectContaining({ userId: MATE_ID, status: 'approved', hasSeat: true })]);
  });

  it('is not said of a captain who waits for the organiser', async () => {
    round({ status: 'pending' });
    expect((await page(CAPTAIN_ID)).captain).not.toHaveProperty('notInRound');
  });

  it('cannot add a friend', async () => {
    const db = round();
    expect(await addTeamMemberCore(CAPTAIN_ID, { shortId: SHORT_ID, friendId: FRIEND_ID })).toEqual({ ok: false, error: 'not_found' });
    expect(db.tables.game_registration_requests).toHaveLength(2);
    expect(notifyInvitedToTeamMock).not.toHaveBeenCalled();
  });

  it.each<[string, TableRow, [string, number][]]>([
    ['with a seat', {}, [[MATE_ID, 1]]],
    ['who has not answered', { status: 'pending' }, []],
  ])('cannot remove a teammate %s: nothing is written, and nobody is told', async (_label, mate, seats) => {
    const db = round({}, { mate, seats });
    const before = structuredClone(db.tables);
    expect(await removeTeamMemberCore(CAPTAIN_ID, { shortId: SHORT_ID, requestId: CHILD_REQUEST_ID })).toEqual({ ok: false, error: 'team_changed' });
    expect(db.tables).toEqual(before);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  describe('a teammate who says no', () => {
    const OTHER_ID = '12121212-1212-4212-8212-121212121212';
    const answer = async (seats: [string, number][], captain: TableRow = {}) => {
      const db = round(captain, { mate: { status: 'pending' }, seats });
      db.tables.users!.push({ id: MATE_ID, name: 'Ola', nickname: null, email: 'ola@example.test', profile_completed_at: '2026-01-01T00:00:00Z' });
      db.tables.game_registration_requests!.push(request({ id: OLD_REQUEST_ID, user_id: FRIEND_ID }));
      expect(await declineTeamInviteCore(MATE_ID, { shortId: SHORT_ID, requestId: CHILD_REQUEST_ID })).toEqual({ ok: true });
      expect(db.tables.game_registration_requests![1]).toMatchObject({ status: 'rejected' });
      return db.tables.game_players!.map((p) => p.user_id);
    };

    it('keeps the seat on another team', async () => {
      expect(await answer([[MATE_ID, 2], [OTHER_ID, 2], [FRIEND_ID, 1]])).toEqual([MATE_ID, OTHER_ID, FRIEND_ID]);
      expect(await answer([[MATE_ID, 3], [FRIEND_ID, 1]])).toEqual([MATE_ID, FRIEND_ID]);
    });

    it('keeps the seat while the captain waits for the organiser: the team has none yet', async () => {
      expect(await answer([[MATE_ID, 1]], { status: 'pending' })).toEqual([MATE_ID]);
    });
  });

  describe('a teammate the captain removes is told what they have left', () => {
    const told = async (seats: [string, number][], captain: TableRow = {}, fail = false) => {
      const db = round(captain, { seats });
      if (fail) failSeatReadAfterRemoval(db);
      expect(await removeTeamMemberCore(CAPTAIN_ID, { shortId: SHORT_ID, requestId: CHILD_REQUEST_ID })).toEqual({ ok: true });
      return {
        reasons: notifyMock.mock.calls.map(([sent]) => {
          const n = sent as { userId: string; kind: string; payload: { reason_code: string } };
          return [n.userId, n.kind, n.payload.reason_code];
        }),
        seated: db.tables.game_players!.some((p) => p.user_id === MATE_ID),
      };
    };
    /** Only the read that asks for the teammate's seat once their request is gone. */
    const failSeatReadAfterRemoval = (db: ReturnType<typeof round>) => {
      const from = db.from;
      db.from = (table) => {
        const query = from(table);
        const select = query.select!;
        const gone = db.tables.game_registration_requests!.length === 1;
        query.select = (...args: never[]) => {
          if (gone && table === 'game_players' && String(args[0]) === 'user_id') {
            query.maybeSingle = async () => ({ data: null, error: DB_ERR });
          }
          return select(...args);
        };
        return query;
      };
    };
    const STAYS = { reasons: [[MATE_ID, 'registration_rejected', 'team_removed_still_in_round']], seated: true };
    const LEAVES = { reasons: [[MATE_ID, 'registration_rejected', 'team_removed']], seated: false };

    it('the seat went with the team', async () => {
      expect(await told([[CAPTAIN_ID, 1], [MATE_ID, 1]])).toEqual(LEAVES);
    });

    it('they had no seat', async () => {
      expect(await told([[CAPTAIN_ID, 1]])).toEqual(LEAVES);
    });

    it('they have a seat on another team', async () => {
      expect(await told([[CAPTAIN_ID, 1], [MATE_ID, 2]])).toEqual(STAYS);
    });

    it('they have a seat, and the captain waits for the organiser', async () => {
      expect(await told([[MATE_ID, 2]], { status: 'pending' })).toEqual(STAYS);
    });

    it('a seat that could not be read is not guessed: removed, and no notice', async () => {
      expect(await told([[CAPTAIN_ID, 1], [MATE_ID, 2]], {}, true)).toEqual({ reasons: [], seated: true });
    });
  });

  it('a captain who waits for the organiser can still remove one', async () => {
    const db = round({ status: 'pending' }, { mate: { status: 'pending' }, seats: [] });
    expect(await removeTeamMemberCore(CAPTAIN_ID, { shortId: SHORT_ID, requestId: CHILD_REQUEST_ID })).toEqual({ ok: true });
    expect(db.tables.game_registration_requests).toHaveLength(1);
  });

  it.each(['scheduled', 'active'])('a teammate taken off as well is not in the round either (%s)', async (status) => {
    round({}, { seats: [], status });
    const view = await page(MATE_ID);
    expect(view.members).toEqual([expect.objectContaining({ userId: MATE_ID, status: 'approved', notInRound: true })]);
    expect(ownAnswer(view)).toBe('none');
  });

  it.each([
    ['withdrew the team', { status: 'withdrawn', decided_by_user_id: CAPTAIN_ID }],
    ['was turned down', { status: 'rejected', decided_by_user_id: ORGANISER_ID }],
  ])('a captain who %s, and whom the organiser added again, has a seat', async (_label, captain) => {
    round(captain, { mate: captain, seats: [[CAPTAIN_ID, 2]] });
    expect((await page(CAPTAIN_ID)).captain).toMatchObject({ status: captain.status, hasSeat: true });
    round(captain, { mate: captain, seats: [] });
    expect((await page(CAPTAIN_ID)).captain).not.toHaveProperty('hasSeat');
  });
});

describe('#3192: the team page says what a yes does', () => {
  const OTHER_ID = '12121212-1212-4212-8212-121212121212';
  const request = (over: TableRow): TableRow => ({
    game_id: GAME_ID, status: 'pending', is_team_captain: false, team_name: 'Lag A', team_request_id: CAPTAIN_REQUEST_ID, decided_by_user_id: null, decided_at: null, ...over,
  });
  const seat = (user_id: string, team_number: number | null): TableRow => ({ game_id: GAME_ID, user_id, team_number, flight_number: 1, withdrawn_at: null });

  /** The sentence the teammate reads, and then the seat their yes gives. */
  async function readAndSayYes(game: Record<string, unknown>, captainStatus: string, seats: TableRow[]) {
    getGameByShortIdMock.mockResolvedValue(makeGame(game));
    const db = tableDouble({
      users: [{ id: MATE_ID, name: 'Ola', nickname: null, email: 'ola@example.test', is_guest: false, deleted_at: null, profile_completed_at: '2026-01-01T00:00:00Z' }],
      game_registration_requests: [
        request({ id: CAPTAIN_REQUEST_ID, user_id: CAPTAIN_ID, is_team_captain: true, team_request_id: null, status: captainStatus }),
        request({ id: CHILD_REQUEST_ID, user_id: MATE_ID }),
      ],
      game_players: seats,
    });
    adminMock = db as unknown as typeof adminMock;
    const view = await loadTeamDashboard(SHORT_ID, MATE_ID);
    if (view.kind !== 'member') throw new Error(`expected member, got ${view.kind}`);
    expect(await acceptTeamInviteCore(MATE_ID, { shortId: SHORT_ID, requestId: CHILD_REQUEST_ID })).toEqual({ ok: true });
    return { says: view.game.joinEffect, seat: db.tables.game_players!.find((p) => p.user_id === MATE_ID)?.team_number ?? null };
  }

  const FULL_TEAM = [seat(CAPTAIN_ID, 1), seat(FRIEND_ID, 1), seat(OTHER_ID, 1)];
  it.each<[string, string, TableRow[], { says: string; seat: number | null }]>([
    ['the team is approved', 'approved', [seat(CAPTAIN_ID, 1)], { says: 'instant', seat: 1 }],
    ['the organiser gave the teammate the seat already', 'approved', [seat(CAPTAIN_ID, 1), seat(MATE_ID, 1)], { says: 'instant', seat: 1 }],
    ['the team is full', 'approved', FULL_TEAM, { says: 'instant', seat: 1 }],
    ['the organiser gave the captain a seat, and the request still waits', 'pending', [seat(CAPTAIN_ID, 2)], { says: 'instant', seat: 2 }],
    ['the team waits for the organiser', 'pending', [], { says: 'approval', seat: null }],
    ['the organiser took the captain off the round', 'approved', [], { says: 'approval', seat: null }],
    ['the captain has no team number', 'approved', [seat(CAPTAIN_ID, null)], { says: 'approval', seat: null }],
  ])('%s', async (_label, captainStatus, seats, expected) => {
    for (const registration_mode of ['open', 'manual_approval']) {
      expect(await readAndSayYes({ registration_mode }, captainStatus, structuredClone(seats))).toEqual(expected);
    }
  });

  it('the round is full: a yes still gives the seat on the approved team', async () => {
    expect(await readAndSayYes({ registration_mode: 'open', registration_cap: 3 }, 'approved', structuredClone(FULL_TEAM))).toEqual({ says: 'instant', seat: 1 });
  });
});
