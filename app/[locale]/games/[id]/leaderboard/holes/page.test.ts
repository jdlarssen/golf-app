import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { buildSupabaseMock, makeLocaleRedirectMock, RedirectError } from '@/tests/serverActionMocks';

const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) => redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no', getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));
vi.mock('./holesData', () => ({
  getDrilldownContext: async () => ({
    supabase: buildSupabaseMock([{ data: { is_admin: false }, error: null }]),
    userId: 'selma',
  }),
}));

import LeaderboardHolesPage from './page';

beforeEach(() => {
  redirectMock.mockClear();
});

describe('hole-by-hole for a cup group\'s scorecard (#3174)', () => {
  it('goes to the cup, like the board: the card has no standing of its own', async () => {
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: {
        id: 'card-1',
        status: 'active',
        game_mode: 'solo_strokeplay',
        mode_config: { kind: 'solo_strokeplay', team_size: 1 },
        is_round_card: true,
        tournament_id: 'cup-1',
        score_visibility: 'live',
        created_by: 'kari',
      },
      players: [{ user_id: 'selma' }],
    } as never);

    await expect(
      LeaderboardHolesPage({ params: Promise.resolve({ id: 'card-1' }), searchParams: Promise.resolve({}) }),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenCalledWith(expect.objectContaining({ href: '/cup/cup-1' }));
  });
});
