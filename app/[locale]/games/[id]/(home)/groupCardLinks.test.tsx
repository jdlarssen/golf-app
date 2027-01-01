import { render } from '@testing-library/react';
import { after } from 'next/server';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { notifyPlayersGameStarted } from '@/lib/notifications/events';
import { startScheduledGame } from '@/lib/games/startScheduledGame';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: vi.fn() }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));
const admin = vi.hoisted(() => ({ games: [] as unknown[], cup: 'active' }));
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => buildSupabaseMock([], {}, { byTable: { games: admin.games as never, tournaments: [{ data: { status: admin.cup }, error: null }] } }),
}));
const joins = { courses: { name: 'Bogstad' }, tee_boxes: null as object | null, hcp_allowance_pct: 100, hcp_max_strokes: null };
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
vi.mock('@/lib/games/startScheduledGame', () => ({ startScheduledGame: vi.fn() }));
vi.mock('@/lib/notifications/events', () => ({ notifyPlayersGameStarted: vi.fn() }));
vi.mock('@/lib/games/syncDerivedGamesStatus', () => ({ startDerivedGames: vi.fn() }));
vi.mock('./FinishGameCard', () => ({ FinishGameCard: () => null }));
vi.mock('./ScheduledActionsCard', () => ({
  ScheduledActionsCard: ({ calendarHref }: { calendarHref: string | null }) => calendarHref && <a data-testid="calendar" href={calendarHref} />,
}));
vi.mock('../GameStartListener', () => ({ GameStartListener: () => null }));
vi.mock('./FlightRoster', () => ({ FlightRoster: () => null, FlightRosterSkeleton: () => null }));
vi.mock('./DraftTeamsOverview', () => ({
  DraftTeamsOverview: ({ seatsOnly }: { seatsOnly?: boolean }) => <i data-testid="draft-players">{seatsOnly ? 'seats' : 'teams'}</i>,
}));
vi.mock('./CupStandingsLink', () => ({ CupStandingsLink: () => null }));
vi.mock('../KnockoutLink', () => ({ KnockoutLink: () => null }));

import { MIXED_ROUND_READY_SETUPS } from '@/lib/games/mixedRound';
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
        id: 'g1', game: game('active', over) as never, locale: 'no', spectateToken: null, embed: { compact: false, height: 400 }, doors: { start: true, time: true, closed: null, alone: null },
        ceremonyOpen: false, errorBanner: null, statusBanner: null,
      }),
    );
    expect(rankings(container)).toEqual(hrefs);
    expect(queryByTestId('live-follow') !== null).toBe(live);
  });
});

// #3174: a cup and a league take the category from the profile, and the start clamps
// it to the tee. The page shows those numbers before the start as well.
describe('a woman on a tee with men’s numbers only, before the start', () => {
  const MENS_ONLY = {
    name: 'Gul', slope_mens: 125, course_rating_mens: 70.1, par_total_mens: 72,
    slope_ladies: null, course_rating_ladies: null, par_total_ladies: null,
    slope_juniors: null, course_rating_juniors: null, par_total_juniors: null,
  };
  it.each([
    ['a cup match', { tournament_id: 'cup' }, true],
    ['a league flight', { league_round_id: 'round' }, true],
    ['any other round', {}, false],
  ])('%s', async (_what, over, shown) => {
    joins.tee_boxes = MENS_ONLY;
    onTestFinished(() => void (joins.tee_boxes = null));
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: game('scheduled', over),
      players: [{ ...me, tee_gender: 'ladies', course_handicap: null, submitted_at: null }],
    } as never);
    const { getByTestId } = render(await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({}) } as never));
    expect(getByTestId('course-holes').textContent?.includes('Par 72')).toBe(shown);
  });
});

// #3174: the match starts with its round, also when the cup they came from is deleted.
describe('«Start runden nå» on the game page', () => {
  it.each([
    ['an ordinary round', {}, true],
    ['a match whose cup is deleted', { source_game_id: 'card-1' }, false],
  ])('the organiser of %s, planned', async (_what, over, start) => {
    admin.games = [
      { data: { source_game_id: 'card-1', tournaments: null, game_players: [] }, error: null },
      { data: { status: 'scheduled', game_players: [] }, error: null },
    ];
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: game('scheduled', { created_by: 'me', ...over }), players: [{ ...me, submitted_at: null }],
    } as never);
    const { queryByTestId } = render(await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({}) } as never));
    expect(queryByTestId('start-scheduled-game') !== null).toBe(start);
  });

  it.each([
    ['a match in a finished cup', 'finished', null, 'Cupen ble avsluttet før matchen var spilt.'],
    ['a match a withdrawal decided', 'active', '2026-12-20T10:00:00Z', 'Matchen er allerede avgjort uten spill, fordi noen trakk seg. Den kan ikke startes.'],
    ['a planned match', 'active', null, null],
  ])('an organiser who does not play, on %s: the button, or the reason', async (_what, cup, withdrawn_at, reason) => {
    const roster = [{ user_id: 'ola', team_number: 1, withdrawn_at }, { user_id: 'per', team_number: 2, withdrawn_at: null }];
    admin.games = [{
      data: { status: 'scheduled', source_game_id: null, tournament_id: 'cup', game_mode: 'singles_matchplay', mode_config: {}, tournaments: { status: cup }, game_players: roster },
      error: null,
    }];
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: game('scheduled', { created_by: 'me', tournament_id: 'cup' }), players: [{ ...me, user_id: 'kari', submitted_at: null }],
    } as never);
    const { queryByTestId } = render(await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({}) } as never)
      .then((page: { type: (p: object) => Promise<React.ReactElement>; props: object }) => page.type(page.props)));
    expect(queryByTestId('start-scheduled-game') !== null).toBe(reason === null);
    expect(queryByTestId('start-closed-banner')?.textContent ?? null).toBe(reason);
  });
});

it('#3174: the receipt of a match started without its round', async () => {
  vi.mocked(getGameWithPlayers).mockResolvedValue({ game: game('active', { source_game_id: 'card-1' }), players: [me] } as never);
  const { getByTestId } = render(await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({ status: 'match_started' }) } as never));
  expect(getByTestId('game-status-match_started')).toHaveTextContent('Matchen er i gang.');
});

// #3174: a match that will not be played has no place in a calendar.
describe('«Legg til i kalender» on the game page', () => {
  const OUT = '2026-12-20T10:00:00Z';
  const NOT_PLAYED = 'Denne matchen blir ikke spilt.';
  it.each<[string, string, string | null, object, boolean]>([
    ['a withdrawal decided the match', 'active', OUT, {}, false],
    ['the cup is finished', 'finished', null, {}, false],
    ['nobody withdrew', 'active', null, {}, true],
    ['a round outside a cup, with a withdrawal', 'active', OUT, { tournament_id: null }, true],
  ])('%s', async (_what, cup, withdrawn_at, over, offered) => {
    admin.cup = cup;
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: game('scheduled', { game_mode: 'singles_matchplay', mode_config: {}, tournament_id: 'cup', scheduled_tee_off_at: '2099-06-01T10:00:00Z', ...over }),
      players: [{ ...me, submitted_at: null }, { ...me, user_id: 'nina', team_number: 2, submitted_at: null, withdrawn_at }],
    } as never);
    const { container, queryByTestId } = render(await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({}) } as never));
    expect(container.querySelector('h1')?.textContent === NOT_PLAYED).toBe(!offered);
    expect(queryByTestId('calendar') !== null).toBe(offered);
  });
});

// #3174: the visit read the link before the start took the match off its round.
describe('a visit after the start time starts a match that reads a round', () => {
  it.each([
    ['left the round: no other game tells the players', { leftRound: true }, null],
    ['is still on it: the round tells them', {}, 'best-ball'],
  ])('the match %s', async (_what, result, sourceGameId) => {
    vi.clearAllMocks();
    vi.mocked(startScheduledGame).mockResolvedValue({ ok: true, started: true, ...result });
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: game('scheduled', { source_game_id: 'best-ball', tournament_id: 'cup', scheduled_tee_off_at: '2026-12-20T10:00:00Z' }),
      players: [me, { ...me, user_id: 'per' }],
    } as never);
    render(await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({}) } as never));
    for (const [task] of vi.mocked(after).mock.calls) if (String(task).includes('notifyPlayersGameStarted')) await (task as () => unknown)();
    expect(vi.mocked(notifyPlayersGameStarted).mock.calls.map(([players, started]) => [players.map((p) => p.user_id), started.sourceGameId])).toEqual([[['per'], sourceGameId]]);
  });
});

// #3199: where each plays alone, a draft lists the players, not teams.
describe('the players in a draft on the game page', () => {
  it.each([
    ['best ball', { game_mode: 'best_ball', mode_config: { kind: 'best_ball', team_size: 2 } }, 'Lag', 'teams'],
    ['a match', { game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 } }, 'Sider', 'teams'],
    ['stroke play', {}, 'Spillere', 'seats'],
    ['Wolf', { game_mode: 'wolf', mode_config: { kind: 'wolf' } }, 'Spillere', 'seats'],
    ['Byttelag', { game_mode: 'mixed_round', mode_config: MIXED_ROUND_READY_SETUPS.three_by_six }, 'Spillere', 'seats'],
  ])('%s', async (_what, over, label, list) => {
    vi.mocked(getGameWithPlayers).mockResolvedValue({ game: game('draft', over), players: [me] } as never);
    const { getByTestId } = render(
      await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({}) } as never),
    );
    const players = getByTestId('draft-players');
    expect(players).toHaveTextContent(list);
    expect(players.previousElementSibling).toHaveTextContent(new RegExp(`^${label}$`));
  });
});

// #3209: in Byttelag you play on a team on many holes, and `team_number` is a seat.
describe('a finished round on the game page', () => {
  it.each([
    ['stroke play', {}, true],
    ['Byttelag', { game_mode: 'mixed_round', mode_config: MIXED_ROUND_READY_SETUPS.three_by_six }, false],
  ])('%s', async (_what, over, alone) => {
    vi.mocked(getGameWithPlayers).mockResolvedValue({ game: game('finished', over), players: [me] } as never);
    const { container, getByTestId } = render(
      await GameHomePage({ params: Promise.resolve({ id: 'g1', locale: 'no' }), searchParams: Promise.resolve({}) } as never),
    );
    expect(/uten lag/.test(container.textContent ?? '')).toBe(alone);
    expect(container.textContent).not.toMatch(/Lag 1/);
    expect(getByTestId('game-home-handicap-value')).toHaveTextContent('10');
  });
});
