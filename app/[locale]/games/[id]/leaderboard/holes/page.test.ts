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

import { LeaderboardRealtime } from '../LeaderboardRealtime';
import LeaderboardHolesPage from './page';

beforeEach(() => {
  redirectMock.mockClear();
});

describe('hole-by-hole for an active game', () => {
  it.each([
    ['a match on a round card listens on the card, where the strokes stand (#3174)', 'card-1', 'card-1'],
    ['a game with its own strokes listens on itself', null, 'match-1'],
  ])('%s', async (_name, source, listensOn) => {
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: {
        id: 'match-1',
        status: 'active',
        game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
        is_round_card: false,
        source_game_id: source,
        tournament_id: 'cup-1',
        score_visibility: 'live',
        created_by: 'kari',
      },
      players: [{ user_id: 'selma' }],
      // The page reads only these fields of the full cached game.
    } as never);

    const page = await LeaderboardHolesPage({ params: Promise.resolve({ id: 'match-1' }), searchParams: Promise.resolve({}) });
    const listener = [page.props.children].flat().find((child) => child?.type === LeaderboardRealtime);
    expect(listener.props).toEqual({ gameId: listensOn, active: true });
  });
});

describe('hole-by-hole for a cup group\'s scorecard (#3174)', () => {
  it.each([
    ['to the cup, like the board: the card has no standing of its own', { is_round_card: true, tournament_id: 'cup-1' }, '/cup/cup-1'],
    ['to the board, which says so, when the cup is deleted', { is_round_card: false, tournament_id: null }, '/games/card-1/leaderboard'],
  ])('goes %s', async (_name, links, href) => {
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: {
        id: 'card-1',
        status: 'active',
        game_mode: 'solo_strokeplay',
        mode_config: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }] },
        ...links,
        score_visibility: 'live',
        created_by: 'kari',
      },
      players: [{ user_id: 'selma' }],
      // The page reads only these fields of the full cached game.
    } as never);

    await expect(
      LeaderboardHolesPage({ params: Promise.resolve({ id: 'card-1' }), searchParams: Promise.resolve({}) }),
    ).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenCalledWith(expect.objectContaining({ href }));
  });
});
