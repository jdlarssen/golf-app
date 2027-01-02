// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#3192): the clubs for «Klubb-turnering» in the app. A read that got no answer is
 * never «no club» or «no members»: it throws, and the route answers 500. Only the roles
 * can do without one, for the clubs hold them too.
 */

const ME = '11111111-1111-4111-8111-111111111111';
const KARI = '22222222-2222-4222-8222-222222222222';
const CLUB = '55555555-5555-4555-8555-555555555555';

/** What each of the reads is called in the tests, by the columns it asks for. */
const readOf = (op: QueryOp): string => {
  if (op.table === 'users') return op.columns === 'is_admin' ? 'the profile' : 'the members’ names';
  if (op.columns === 'role, groups(id, name, valid_until)') return 'the clubs';
  if (op.columns === 'role, groups(valid_until)') return 'the roles';
  return op.columns === 'group_id, user_id' ? 'the member list' : 'the clubs with members';
};
const GROUPS = { id: CLUB, name: 'Prøve GK', valid_until: null };
const ROWS: Record<string, QueryResponse> = {
  'the profile': { data: { is_admin: false } },
  'the clubs': { data: [{ role: 'owner', groups: GROUPS }] },
  'the roles': { data: [{ role: 'owner', groups: GROUPS }] },
  'the clubs with members': { data: [{ group_id: CLUB, groups: GROUPS }] },
  'the member list': { data: [{ group_id: CLUB, user_id: ME }, { group_id: CLUB, user_id: KARI }] },
  'the members’ names': {
    data: [
      { id: ME, name: 'Per Prøve', nickname: null, hcp_index: 12, profile_completed_at: 'T', gender: 'mens', level: 'normal' },
      { id: KARI, name: 'Kari Prøve', nickname: null, hcp_index: 20, profile_completed_at: 'T', gender: 'ladies', level: 'normal' },
    ],
  },
};
let failing = '';
const fake = createAdminClientMock({
  respond: (op) => (readOf(op) === failing ? { data: null, error: { message: 'no answer' } } : ROWS[readOf(op)]!),
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

import { getAppClubOptions } from './appClubOptions';

beforeEach(() => {
  fake.reset();
  failing = '';
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('getAppClubOptions', () => {
  it('gives the club with its members', async () => {
    const options = await getAppClubOptions(ME);
    expect(options.canCreateClubGame).toBe(true);
    expect(options.clubs).toEqual([{ id: CLUB, name: 'Prøve GK', role: 'owner', memberCount: 2 }]);
    expect(options.membersByClub[CLUB]!.map((m) => m.name)).toEqual(['Kari Prøve', 'Per Prøve']);
  });

  it('the roles without an answer: the clubs say who runs one', async () => {
    failing = 'the roles';
    expect((await getAppClubOptions(ME)).canCreateClubGame).toBe(true);
  });

  it.each(Object.keys(ROWS).filter((read) => read !== 'the roles'))('%s: no answer is an error, not an empty list', async (read) => {
    failing = read;
    await expect(getAppClubOptions(ME)).rejects.toMatchObject({ message: expect.stringContaining('no answer') });
  });
});
