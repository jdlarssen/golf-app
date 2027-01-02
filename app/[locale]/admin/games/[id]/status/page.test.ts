import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { buildSupabaseMock, makeRedirectMock, RedirectError } from '@/tests/serverActionMocks';

const redirectMock = makeRedirectMock();
vi.mock('@/i18n/navigation', () => ({ redirect: (arg: { href: string }) => redirectMock(arg.href) }));
const { client } = vi.hoisted(() => ({ client: { current: null as unknown } }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client.current }));
vi.mock('@/lib/admin/auth', () => ({ requireAdmin: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => client.current }));
vi.mock('@/lib/games/remindUnsubmitted', () => ({ previewReminder: vi.fn(async () => ({ ok: false, reason: 'not_active' })) }));
vi.mock('@/components/ui/AdminShell', () => ({ AdminShell: 'main' }));
vi.mock('@/components/ui/TopBar', () => ({ TopBar: () => null }));
vi.mock('@/components/ui/BrassRibbon', () => ({ BrassRibbon: () => null }));
vi.mock('@/components/games/TeeShotOrganizerNotice', () => ({ TeeShotOrganizerNotice: () => null }));
vi.mock('./actions', () => ({ remindUnsubmittedPlayers: vi.fn(), remindUnconfirmedPlayers: vi.fn() }));
vi.mock('./RemindButton', () => ({ RemindButton: ({ testId, count }: { testId: string; count: number }) => `${testId}: ${count}` }));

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

// #3174: a guest gets no reminder (`sendUnconfirmedReminders`), so the button and the badges leave guests out.
it.each([
  ['one of them is a guest', true, 1],
  ['both have an account', false, 2],
])('counts the unconfirmed players who get a reminder, %s', async (_what, is_guest, count) => {
  const row = (user_id: string, over: object, guest = false) => ({
    user_id, team_number: null, submitted_at: null, submitted_by_user_id: null, approved_at: null,
    withdrawn_at: null, accepted_at: null, ...over, users: { name: user_id, nickname: null, email: '', is_guest: guest },
  });
  const game = {
    id: 'g1', name: 'Onsdagsrunden', status: 'active', require_peer_approval: false, courses: null, hole_from: 1,
    hole_to: 18, game_mode: 'stableford', mode_config: null, source_game_id: null,
  };
  const players = [
    row('Kari', { accepted_at: '2026-12-25T10:00:00Z' }),
    row('Ola', {}),
    row('Nora', {}, is_guest),
    row('Per', { withdrawn_at: '2026-12-25T10:00:00Z' }),
  ];
  client.current = buildSupabaseMock([], {}, {
    byTable: {
      games: [{ data: game, error: null }],
      game_players: [{ data: players, error: null }],
      scores: [{ data: [], error: null }],
    },
  });
  render(await GameStatusPage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) }));
  expect(screen.getByText(new RegExp(`status-remind-unconfirmed-button: ${count}`))).toBeTruthy();
  expect(screen.getAllByText('Ikke bekreftet')).toHaveLength(count);
});
