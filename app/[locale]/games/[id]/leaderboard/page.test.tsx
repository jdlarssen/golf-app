import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

const { subscribe } = vi.hoisted(() => ({ subscribe: vi.fn() }));
vi.mock('@/lib/sync/realtimeChannel', () => ({
  subscribeRealtimeChannel: (name: string, attach: (channel: unknown) => unknown) => {
    const channel = {
      on: (_event: string, filter: { table: string; filter: string }) => {
        subscribe(name, filter.table, filter.filter);
        return channel;
      },
    };
    attach(channel);
    return () => {};
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }), notFound: vi.fn() }));
vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'no' }));
vi.mock('@/i18n/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/notifications/markRead', () => ({ markReadOnVisit: vi.fn() }));
vi.mock('@/app/[locale]/spectate/[token]/SpectatePoller', () => ({ SpectatePoller: () => null }));
vi.mock('@/components/SponsorStrip', () => ({ SponsorStrip: () => null }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));
vi.mock('./leaderboardContent', () => ({ renderLeaderboardContent: async () => null }));
vi.mock('./leaderboardContext', () => ({
  getLeaderboardContext: async () => ({
    supabase: buildSupabaseMock([{ data: { is_admin: false }, error: null }]),
    userId: 'selma',
  }),
}));

import LeaderboardPage from './page';

async function open(game: { status: string; source_game_id: string | null }) {
  vi.mocked(getGameWithPlayers).mockResolvedValue({
    game: {
      id: 'match-1',
      game_mode: 'singles_matchplay',
      mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
      is_round_card: false,
      tournament_id: 'cup-1',
      league_round_id: null,
      score_visibility: 'live',
      created_by: 'kari',
      prizes: null,
      ...game,
    },
    players: [{ user_id: 'selma', withdrawn_at: null }],
  } as never);
  const page = await LeaderboardPage({ params: Promise.resolve({ id: 'match-1' }), searchParams: Promise.resolve({}) });
  render(page as ReactElement);
}

beforeEach(() => {
  subscribe.mockClear();
});

// #3174: the match has no strokes of its own, so a listener on its own id never
// hears one. The shell inside the board listens there; the page adds the card.
describe('the open board of a match on a round card', () => {
  it('refreshes on strokes where they stand: on the card', async () => {
    await open({ status: 'active', source_game_id: 'card-1' });
    expect(subscribe).toHaveBeenCalledWith('leaderboard-live:card-1', 'scores', 'game_id=eq.card-1');
  });

  it.each([
    ['a game with its own strokes', { status: 'active', source_game_id: null }],
    ['a finished match', { status: 'finished', source_game_id: 'card-1' }],
  ])('adds no listener for %s', async (_name, game) => {
    await open(game);
    expect(subscribe).not.toHaveBeenCalled();
  });
});
