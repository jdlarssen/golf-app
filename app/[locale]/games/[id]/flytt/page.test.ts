import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSupabaseMock, makeRedirectMock, RedirectError } from '@/tests/serverActionMocks';

const redirectMock = makeRedirectMock();
vi.mock('@/i18n/navigation', () => ({ redirect: (arg: { href: string }) => redirectMock(arg.href) }));
const { client } = vi.hoisted(() => ({ client: { current: null as unknown } }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => client.current }));
vi.mock('@/lib/admin/auth', () => ({ requireAdminOrCreator: async () => ({ userId: 'org', isAdmin: false }) }));
vi.mock('@/lib/notifications/notifyGameMoved', () => ({ loadGameMovedRecipients: vi.fn() }));
vi.mock('./MoveGameForm', () => ({ MoveGameForm: () => null }));
vi.mock('@/components/ui/AppShell', () => ({ AppShell: () => null }));

import { loadGameMovedRecipients } from '@/lib/notifications/notifyGameMoved';
import MoveGamePage from './page';

// #3174: the page sends on for the same reasons as the save, before a time is chosen.
describe('«Flytt runden»: who gets the form', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['a match that reads another round', { source_game_id: 'card-1' }, '/games/card-1/flytt'],
    ['a card in a draft cup', { is_round_card: true, tournaments: { status: 'draft' } }, '/games/g1?error=card_time_in_setup'],
    ['a started card in a draft cup', { status: 'active', is_round_card: true, tournaments: { status: 'draft' } }, '/games/g1'],
    ['a match in a draft cup', { tournaments: { status: 'draft' } }, '/games/g1?error=card_time_in_setup'],
    ['a round in a finished cup', { tournaments: { status: 'finished' } }, '/games/g1?error=finished_cup_time'],
    ['a card without a time, in a draft cup', { scheduled_tee_off_at: null, is_round_card: true, tournaments: { status: 'draft' } }, '/games/g1?error=card_time_in_setup'],
  ])('%s', async (_what, row, landing) => {
    client.current = buildSupabaseMock([
      {
        data: { id: 'g1', name: 'Gruppe 1', status: 'scheduled', scheduled_tee_off_at: '2027-05-08T08:00:00.000Z', timezone: 'Europe/Oslo', is_round_card: false, source_game_id: null, courses: null, tournaments: null, ...row },
        error: null,
      },
    ]);
    const page = MoveGamePage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) });
    await expect(page).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenLastCalledWith(landing);
  });

  it('a round without a time in a started cup gets the form, and no list of people to tell', async () => {
    client.current = buildSupabaseMock([
      {
        data: { id: 'g1', name: 'Gruppe 1', status: 'scheduled', scheduled_tee_off_at: null, timezone: 'Europe/Oslo', is_round_card: true, source_game_id: null, courses: null, tournaments: { status: 'active' } },
        error: null,
      },
    ]);
    await expect(MoveGamePage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) })).resolves.toBeTruthy();
    expect(redirectMock).not.toHaveBeenCalled();
    expect(loadGameMovedRecipients).not.toHaveBeenCalled();
  });
});
