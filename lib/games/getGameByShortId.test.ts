import { describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

let db: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db }));
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), cache: (fn: unknown) => fn }));

import { getGameByShortId } from './getGameByShortId';
import { isSignupClosed } from './signupClosed';

// #3174: the page, the app and every write read this row, so the rule in
// signupClosed.ts only holds there if the links come with it.
describe('getGameByShortId', () => {
  it('reads what ties the round to a cup, so its signup is closed', async () => {
    db = buildSupabaseMock([{ data: { id: 'g1', signups_closed_at: null, tournament_id: 'cup' }, error: null }]);
    expect(isSignupClosed((await getGameByShortId('abcd1234'))!)).toBe(true);
    expect(db.__fromCalls.find((c) => c.method === 'select')?.args[0]).toMatch(/tournament_id.*is_round_card.*source_game_id/);
  });

  it('a failed read throws, and only a missing round is null', async () => {
    db = buildSupabaseMock([{ data: null, error: { message: 'timeout' } }]);
    await expect(getGameByShortId('abcd1234')).rejects.toMatchObject({ message: 'timeout' });
    db = buildSupabaseMock([{ data: null, error: null }]);
    expect(await getGameByShortId('abcd1234')).toBeNull();
  });
});
