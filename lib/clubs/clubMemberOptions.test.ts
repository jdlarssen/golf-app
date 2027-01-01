import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

const { state } = vi.hoisted(() => ({ state: { admin: null as unknown } }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => state.admin }));

import { getFriendPlayerOptions } from '@/lib/friends/getFriendPlayerOptions';
import { getClubMemberOptionsForClub } from './getClubMemberOptionsForClub';
import { getClubMemberPlayerOptions } from './getClubMemberPlayerOptions';

const person = (id: string) => ({
  id, name: id, nickname: null, hcp_index: '12.4', profile_completed_at: '2026-01-01', gender: null, level: 'normal',
});
const ids = Array.from({ length: 250 }, (_, i) => `u${i}`);
const slices = [ids.slice(0, 100), ids.slice(100, 200), ids.slice(200)];
const userReads = slices.map((slice) => ({ data: slice.map(person), error: null }));
const boom = { data: null, error: { message: 'boom' } };

const LOOKUPS = [
  {
    name: 'getClubMemberPlayerOptions',
    first: [
      { data: [{ group_id: 'klubb', groups: { valid_until: null } }], error: null },
      { data: ids.map((user_id) => ({ group_id: 'klubb', user_id })), error: null },
    ],
    run: async () => (await getClubMemberPlayerOptions('meg')).options,
  },
  {
    name: 'getClubMemberOptionsForClub',
    first: [{ data: ids.map((user_id) => ({ user_id })), error: null }],
    run: () => getClubMemberOptionsForClub('klubb'),
  },
  {
    name: 'getFriendPlayerOptions',
    first: [
      {
        data: ids.map((id) => ({ id: `f-${id}`, requester_id: 'meg', addressee_id: id, status: 'accepted' })),
        error: null,
      },
    ],
    run: () => getFriendPlayerOptions('meg'),
  },
];

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe.each(LOOKUPS)('$name', ({ first, run }) => {
  // One request with every id is too long an address, and would fail each time.
  it('reads a long list in slices of at most 100 people', async () => {
    const admin = buildSupabaseMock([...first, ...userReads]);
    state.admin = admin;

    expect((await run()).map((p) => p.id)).toEqual(ids);
    const asked = admin.__fromCalls
      .filter((call) => call.table === 'users' && call.method === 'in')
      .map((call) => call.args[1]);
    expect(asked).toEqual(slices);
  });

  it('throws when a read fails, whichever one it is', async () => {
    for (let n = 0; n < first.length; n++) {
      state.admin = buildSupabaseMock([...first.slice(0, n), boom]);
      await expect(run()).rejects.toMatchObject({ message: 'boom' });
    }
    state.admin = buildSupabaseMock([...first, userReads[0]!, boom, userReads[2]!]);
    await expect(run()).rejects.toMatchObject({ message: 'boom' });
  });
});
