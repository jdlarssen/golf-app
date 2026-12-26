import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: vi.fn() }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));
const admin = vi.hoisted(() => ({ games: [] as unknown[] }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => buildSupabaseMock([], {}, { byTable: { games: admin.games as never } }) }));
const joins = { courses: { name: 'Bogstad' }, tee_boxes: null, hcp_allowance_pct: 100, hcp_max_strokes: null };
vi.mock('./gameContext', () => ({
  getGameContext: async () => ({
    userId: 'me',
    supabase: buildSupabaseMock([], {}, {
      byTable: {
        games: [{ data: joins, error: null }],
        users: [{ data: { profile_completed_at: '2026-01-01', is_admin: false }, error: null }],
      },
    }),
  }),
}));
vi.mock('@/lib/games/readCreatorStartBlock', () => ({ readCreatorStartBlock: async () => null }));
vi.mock('./LiveFollowControl', () => ({ LiveFollowControl: () => <i data-testid="live-follow" /> }));
vi.mock('./FinishGameCard', () => ({ FinishGameCard: () => null }));
vi.mock('./ScheduledActionsCard', () => ({ ScheduledActionsCard: () => null }));
vi.mock('../GameStartListener', () => ({ GameStartListener: () => null }));
vi.mock('./FlightRoster', () => ({ FlightRoster: () => null, FlightRosterSkeleton: () => null }));
vi.mock('./CupStandingsLink', () => ({ CupStandingsLink: () => null }));

import GameHomePage from './page';
import { OrganiserGameView } from './OrganiserGameView';

const TEAM_BALL = { kind: 'solo_strokeplay', team_size: 1, team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }] };
const ORDINARY = { kind: 'solo_strokeplay', team_size: 1 };
const game = (status: string, over: object) => ({
  id: 'g1', name: 'Gruppe 1', status, game_mode: 'solo_strokeplay', mode_config: ORDINARY, is_round_card: false,
  source_game_id: null, tournament_id: null, league_round_id: null, created_by: 'org', hole_from: 1, hole_to: 18,
  scheduled_tee_off_at: null, timezone: 'Europe/Oslo', courses: { name: 'Bogstad' }, tee_boxes: null, ...over,
});
const me = {
  user_id: 'me', team_number: 1, flight_number: 1, course_handicap: 10, tee_gender: 'mens', tee_box: null,
  submitted_at: '2026-12-25T10:00:00Z', approved_at: null, withdrawn_at: null, users: { name: 'Meg', nickname: null },
};

// #3174: nobody is ranked on a cup group's scorecard, also when the cup is
// deleted and only the team ball is left on it. So no page links to a ranking.
describe('the links to a ranking on the game page', () => {
  beforeEach(() => vi.clearAllMocks());
  const rankings = (container: HTMLElement) =>
    [...container.querySelectorAll('a')].map((a) => a.getAttribute('href')).filter((href) => href?.includes('/leaderboard'));

  it.each([
    ['an ordinary round', {}, ['/games/g1/leaderboard', '/games/g1/leaderboard/holes']],
    ['a card whose cup is deleted', { mode_config: TEAM_BALL }, []],
    ['a card in a cup', { is_round_card: true, tournament_id: 'cup' }, []],
  ])('a player on %s, finished', async (_what, over, hrefs) => {
    vi.mocked(getGameWithPlayers).mockResolvedValue({ game: game('finished', over), players: [me] } as never);
    const { container } = render(await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({}) } as never));
    expect(rankings(container)).toEqual(hrefs);
    expect(container.querySelector('a[href="/games/g1/scorecard"]')).not.toBeNull();
  });

  it.each([
    ['an ordinary round', {}, ['/games/g1/leaderboard'], true],
    ['a card whose cup is deleted', { mode_config: TEAM_BALL }, [], false],
    ['a card in a cup', { is_round_card: true, tournament_id: 'cup' }, [], false],
  ])('an organiser who does not play, on %s being played', async (_what, over, hrefs, live) => {
    const { container, queryByTestId } = render(
      await OrganiserGameView({
        id: 'g1', game: game('active', over) as never, locale: 'no', spectateToken: null, embed: { compact: false, height: 400 }, doors: { start: true, time: true, cupFinished: false },
        ceremonyOpen: false, errorBanner: null, statusBanner: null,
      }),
    );
    expect(rankings(container)).toEqual(hrefs);
    expect(queryByTestId('live-follow') !== null).toBe(live);
  });
});

// #3174: the match starts with its round, also when the cup they came from is deleted.
describe('«Start runden nå» on the game page', () => {
  it.each([
    ['an ordinary round', {}, true],
    ['a match whose cup is deleted', { source_game_id: 'card-1' }, false],
  ])('the organiser of %s, planned', async (_what, over, start) => {
    admin.games = [
      { data: { source_game_id: 'card-1', tournaments: null }, error: null },
      { data: { status: 'scheduled', game_players: [] }, error: null },
    ];
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: game('scheduled', { created_by: 'me', ...over }), players: [{ ...me, submitted_at: null }],
    } as never);
    const { queryByTestId } = render(await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({}) } as never));
    expect(queryByTestId('start-scheduled-game') !== null).toBe(start);
  });

  it.each([
    ['finished', false],
    ['active', true],
  ])('an organiser who does not play, in a cup that is %s: the button is there: %s, or the reason is', async (cup, start) => {
    admin.games = [{ data: { source_game_id: null, tournaments: { status: cup } }, error: null }];
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: game('scheduled', { created_by: 'me', tournament_id: 'cup' }), players: [{ ...me, user_id: 'kari', submitted_at: null }],
    } as never);
    const { queryByTestId } = render(await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({}) } as never)
      .then((page: { type: (p: object) => Promise<React.ReactElement>; props: object }) => page.type(page.props)));
    expect(queryByTestId('start-scheduled-game') !== null).toBe(start);
    expect(queryByTestId('cup-finished-banner')?.textContent ?? null).toBe(start ? null : 'Cupen ble avsluttet før kampen var spilt.');
  });
});
