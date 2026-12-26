import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { findMount } from '@/tests/pageMount';
import { buildSupabaseMock, makeLocaleRedirectMock, RedirectError } from '@/tests/serverActionMocks';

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
const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) => redirectMock(arg),
}));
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

import no from '@/messages/no.json';
import { GroupCardWithoutCup } from './GroupCardWithoutCup';
import LeaderboardPage from './page';
import { RevansjeCtaProvider } from './RevansjeCta';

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
    // The page reads only these fields of the full cached game.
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

// #3199: the web wizard cannot set up a minicup, so the button would open it empty.
it.each([
  ['stableford', true],
  ['mini_cup', false],
])('«Revansje?» on a finished %s round: %s', async (game_mode, offered) => {
  vi.mocked(getGameWithPlayers).mockResolvedValue({
    game: {
      id: 'round-1', game_mode, mode_config: { kind: game_mode }, is_round_card: false, tournament_id: null, league_round_id: null,
      source_game_id: null, score_visibility: 'live', created_by: 'kari', prizes: null, status: 'finished',
    },
    players: [{ user_id: 'selma', withdrawn_at: null }],
    // The page reads only these fields of the full cached game.
  } as never);
  const page = await LeaderboardPage({ params: Promise.resolve({ id: 'round-1' }), searchParams: Promise.resolve({}) });
  expect((await findMount(page, RevansjeCtaProvider)) !== null).toBe(offered);
});

// #3174: deleting the cup clears the flag and leaves the team-ball holes, so as
// stroke play the captain would win with the team's strokes.
describe("the board of a cup group's scorecard", () => {
  const card = (game: { status: string; tournament_id: string | null }) =>
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: {
        id: 'card-1',
        name: 'Gruppe 2',
        game_mode: 'solo_strokeplay',
        mode_config: { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 9, format: 'foursomes_matchplay' }] },
        is_round_card: false,
        source_game_id: null,
        created_by: 'kari',
        ...game,
      },
      players: [{ user_id: 'selma', withdrawn_at: null }],
      // The page reads only these fields of the full cached game.
    } as never);
  const load = () => LeaderboardPage({ params: Promise.resolve({ id: 'card-1' }), searchParams: Promise.resolve({}) });

  it('the cup is deleted: nobody is placed, and the scorecard has the strokes', async () => {
    card({ status: 'finished', tournament_id: null });
    const page = (await load()) as ReactElement<Parameters<typeof GroupCardWithoutCup>[0]>;
    expect(page.type).toBe(GroupCardWithoutCup);
    render(await GroupCardWithoutCup(page.props));
    expect(screen.getByText(/Gruppe 2 er ferdig/)).toBeInTheDocument();
    expect(screen.getByText(no.leaderboard.groupCard.noPlacing)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: no.leaderboard.groupCard.scorecardLink })).toHaveAttribute('href', '/games/card-1/scorecard');
  });

  it('the cup is there: on to it', async () => {
    card({ status: 'active', tournament_id: 'cup-1' });
    await expect(load()).rejects.toBeInstanceOf(RedirectError);
    expect(redirectMock).toHaveBeenCalledWith(expect.objectContaining({ href: '/cup/cup-1' }));
  });
});
