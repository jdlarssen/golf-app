// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';
import { MAX_PERSONAL_CUP_PLAYERS } from './limits';

/** Type A (#3174): who the list lets in, and that a failure leaves no guest behind. */

let status: string | null;
let list: { user_id: string; team_number: number | null; group_number: number | null }[];
let inserted: QueryResponse;
/** The one row read again after the list refused a second one. */
let stored: (typeof list)[number] | null;
const fake = createAdminClientMock({
  respond: (op) => {
    if (op.table === 'tournaments') return { data: status && { status } };
    if (op.single) return { data: stored };
    return op.kind === 'insert' ? inserted : { data: list };
  },
});
const deleteUser = vi.fn(async () => ({ error: null }));
const admin = { from: fake.client.from, auth: { admin: { deleteUser } } } as never;

const createGuestUser = vi.fn();
vi.mock('@/lib/games/createGuestPlayer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/games/createGuestPlayer')>()),
  createGuestUser: (...args: unknown[]) => createGuestUser(...args),
}));
let allowed: boolean;
vi.mock('@/lib/admin/rateLimit', () => ({
  consumeAdminInviteRateLimit: async () => allowed,
  getClientIp: async () => '203.0.113.7',
}));

/** The guest the organiser may use again, or none. */
let usable: string | null;
vi.mock('@/lib/games/myGuests', () => ({
  canUseGuestAgain: async (organiserId: string, guestId: string) => organiserId === 'arrangør' && guestId === usable,
}));

import { addCupGuest, signedUpGuests } from './cupGuests';

const EVEN = { name: 'Even', hcp: '18', tee: 'M' };
const add = (over: Partial<Parameters<typeof addCupGuest>[1]> = {}) =>
  addCupGuest(admin, {
    tournamentId: 'cup',
    groupId: null,
    actor: { userId: 'arrangør', isAdmin: false },
    guest: EVEN,
    teamNumber: 2,
    groupNumber: 1,
    ...over,
  });
const inserts = () => fake.ops.filter((op) => op.kind === 'insert').map((op) => op.payload);

beforeEach(() => {
  fake.reset();
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  status = 'draft';
  list = [
    { user_id: 'selma', team_number: 1, group_number: 1 },
    { user_id: 'aksel', team_number: 1, group_number: 1 },
    { user_id: 'tuva', team_number: 2, group_number: 1 },
  ];
  inserted = { data: null };
  stored = null;
  allowed = true;
  usable = null;
  createGuestUser.mockResolvedValue({ ok: true, userId: 'even' });
});

describe('addCupGuest', () => {
  it('puts the guest on the list with the team and the group', async () => {
    expect(await add()).toEqual({ ok: true, userId: 'even' });
    expect(createGuestUser).toHaveBeenCalledWith({ name: 'Even', hcpIndex: 18, tee: 'M' }, { createdBy: 'arrangør' });
    expect(inserts()).toEqual([{ tournament_id: 'cup', user_id: 'even', team_number: 2, group_number: 1 }]);
  });

  it.each([
    ['no name', { guest: { ...EVEN, name: ' ' } }, 'guest_invalid_name'],
    ['a name over 60 characters', { guest: { ...EVEN, name: 'x'.repeat(61) } }, 'guest_invalid_name'],
    ['a team that is full in the group', { teamNumber: 1 as const }, 'group_full'],
    ['a group past the next, empty one', { groupNumber: 3 }, 'invalid_group'],
  ])('%s: refused, and no guest is made', async (_what, over, error) => {
    expect(await add(over)).toEqual({ ok: false, error });
    expect(createGuestUser).not.toHaveBeenCalled();
  });

  it.each([
    ['a cup that has started', () => (status = 'active'), 'not_draft'],
    ['no such cup', () => (status = null), 'not_found'],
    ['too many in a short time', () => (allowed = false), 'rate_limited'],
  ])('%s: refused, and no guest is made', async (_what, given, error) => {
    given();
    expect(await add()).toEqual({ ok: false, error });
    expect(createGuestUser).not.toHaveBeenCalled();
  });

  it('a personal cup has a cap; a club cup and an admin do not', async () => {
    list = Array.from({ length: MAX_PERSONAL_CUP_PLAYERS }, (_, i) => ({ user_id: `p${i}`, team_number: null, group_number: null }));
    expect(await add()).toEqual({ ok: false, error: 'too_many_players' });
    expect((await add({ groupId: 'club' })).ok).toBe(true);
    expect((await add({ actor: { userId: 'arrangør', isAdmin: true } })).ok).toBe(true);
  });

  it.each([
    ['blocked_word', 'blocked_word'],
    ['guest_auth_create_failed', 'guest_add_failed'],
    ['guest_profile_update_failed', 'guest_add_failed'],
  ])('the guest is not made (%s): %s, and nothing on the list', async (reason, error) => {
    createGuestUser.mockResolvedValue({ ok: false, error: reason });
    expect(await add()).toEqual({ ok: false, error });
    expect(inserts()).toEqual([]);
  });

  it('the list refuses the row: the guest is deleted again', async () => {
    inserted = { data: null, error: { message: 'boom' } };
    expect(await add()).toEqual({ ok: false, error: 'guest_add_failed' });
    expect(deleteUser).toHaveBeenCalledWith('even');
  });
});

describe('addCupGuest with a guest from before', () => {
  const again = { guestId: 'bo' };
  beforeEach(() => {
    usable = 'bo';
  });

  it('puts the same guest on the list, and makes no new one', async () => {
    allowed = false; // the limit is on making guests
    expect(await add(again)).toEqual({ ok: true, userId: 'bo' });
    expect(createGuestUser).not.toHaveBeenCalled();
    expect(inserts()).toEqual([{ tournament_id: 'cup', user_id: 'bo', team_number: 2, group_number: 1 }]);
  });

  it('a guest the organiser cannot use again: a new guest, and nothing is said about it', async () => {
    usable = null;
    expect(await add(again)).toEqual({ ok: true, userId: 'even' });
    expect(inserts()).toMatchObject([{ user_id: 'even' }]);
  });

  it('the list refuses the row: the guest from before is never deleted', async () => {
    inserted = { data: null, error: { message: 'boom' } };
    expect(await add(again)).toEqual({ ok: false, error: 'guest_add_failed' });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('on the list already, when the first answer was lost: fine, and not once more', async () => {
    list.push({ user_id: 'bo', team_number: 2, group_number: 1 });
    expect(await add({ ...again, teamNumber: 1, groupNumber: 2 })).toEqual({
      ok: true,
      userId: 'bo',
      seat: { teamNumber: 2, groupNumber: 1 },
    });
    expect(inserts()).toEqual([]);
  });

  it('came on the list at the same moment: fine, with the seat that was stored', async () => {
    inserted = { data: null, error: Object.assign(new Error('duplicate'), { code: '23505' }) };
    stored = { user_id: 'bo', team_number: 1, group_number: 2 };
    expect(await add(again)).toEqual({ ok: true, userId: 'bo', seat: { teamNumber: 1, groupNumber: 2 } });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('a full group refuses them too', async () => {
    expect(await add({ ...again, teamNumber: 1 })).toEqual({ ok: false, error: 'group_full' });
  });
});

describe('signedUpGuests', () => {
  it('is the guests on the list, not the players and not a deleted guest', async () => {
    const user = (is_guest: boolean, deleted_at: string | null = null, guest_created_by: string | null = null) => ({ name: 'Even', nickname: null, hcp_index: '18.0', is_guest, guest_created_by, deleted_at });
    list = [
      { user_id: 'even', users: user(true) },
      { user_id: 'selma', users: user(false) },
      { user_id: 'borte', users: user(true, '2026-12-01') },
    ] as never;
    expect(await signedUpGuests(admin, 'cup')).toEqual([{ id: 'even', name: 'Even', hcpIndex: 18 }]);
  });

  it('a guest who took over the account after they came on the list still counts', async () => {
    const users = { name: 'Even', nickname: null, hcp_index: '18.0', is_guest: false, guest_created_by: 'arrangør', deleted_at: null };
    list = [{ user_id: 'even', users }] as never;
    expect(await signedUpGuests(admin, 'cup')).toEqual([{ id: 'even', name: 'Even', hcpIndex: 18 }]);
  });
});
