import { describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

let db: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => db }));
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), cache: (fn: unknown) => fn }));

import { getGameByShortId } from './getGameByShortId';
import { isSignupClosed } from './signupClosed';

// #3174: a player who signs up on a cup round gets no side and no match, and
// the round can not start. The page, the app and every write read this row.
describe('the signup of a cup round that matches read', () => {
  it.each([
    ['a group\'s scorecard', { is_round_card: true, tournament_id: 'cup' }, [], true],
    ['a match on another round', { source_game_id: 'card', tournament_id: 'cup' }, [], true],
    ['the round others read', { tournament_id: 'cup' }, [{ id: 'back-9' }], true],
    ['an ordinary cup match', { tournament_id: 'cup' }, [], false],
    ['a round outside a cup', { tournament_id: null }, [{ id: 'never asked' }], false],
  ])('%s: closed %s', async (_what, links, matches, closed) => {
    db = buildSupabaseMock([
      { data: { id: 'g1', short_id: 'abcd1234', signups_closed_at: null, is_round_card: false, source_game_id: null, ...links }, error: null },
      { data: matches, error: null },
    ]);
    const game = await getGameByShortId('abcd1234');
    expect(isSignupClosed(game!)).toBe(closed);
    // The mock answers whatever the select asks for, so the columns are pinned.
    expect(db.__fromCalls.find((c) => c.method === 'select')?.args[0]).toMatch(/tournament_id.*is_round_card.*source_game_id/);
  });

  it('a failed read of the matches is no game, never an open signup', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    db = buildSupabaseMock([
      { data: { id: 'g1', signups_closed_at: null, tournament_id: 'cup' }, error: null },
      { data: null, error: { message: 'timeout' } },
    ]);
    expect(await getGameByShortId('abcd1234')).toBeNull();
    spy.mockRestore();
  });
});
