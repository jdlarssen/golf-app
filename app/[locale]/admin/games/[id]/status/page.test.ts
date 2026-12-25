import { expect, it, vi } from 'vitest';
import { buildSupabaseMock, makeRedirectMock, RedirectError } from '@/tests/serverActionMocks';

const redirectMock = makeRedirectMock();
vi.mock('@/i18n/navigation', () => ({ redirect: (arg: { href: string }) => redirectMock(arg.href) }));
const { client } = vi.hoisted(() => ({ client: { current: null as unknown } }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client.current }));
vi.mock('@/lib/admin/auth', () => ({ requireAdmin: vi.fn() }));
vi.mock('@/lib/games/remindUnsubmitted', () => ({ previewReminder: vi.fn() }));
vi.mock('./actions', () => ({ remindUnsubmittedPlayers: vi.fn(), remindUnconfirmedPlayers: vi.fn() }));
vi.mock('./RemindButton', () => ({ RemindButton: () => null }));

import GameStatusPage from './page';

// #3174: the players deliver on the round the match reads. Under the match's
// own id everyone would stand as not started, also after delivery.
it('a match that reads another round shows the delivery status of that round', async () => {
  const mock = buildSupabaseMock([
    { data: { id: 'match-1', name: 'Match', status: 'active', source_game_id: 'card-1' }, error: null },
  ]);
  client.current = mock;
  const page = GameStatusPage({ params: Promise.resolve({ id: 'match-1' }), searchParams: Promise.resolve({}) });
  await expect(page).rejects.toBeInstanceOf(RedirectError);
  expect(redirectMock).toHaveBeenLastCalledWith('/admin/games/card-1/status');
  expect(mock.__fromCalls.find((c) => c.method === 'select')?.args[0]).toContain('source_game_id');
});
