import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findElement } from '@/tests/findElement';
import { buildSupabaseMock, type QueryResult } from '@/tests/serverActionMocks';

/**
 * The pages of a round ask «is this an admin?» about someone who is not in it
 * (#3199). Without an answer they say «prøv igjen» through the error screen, never
 * «finnes ikke». A player and the organiser need no such answer, so they notice
 * nothing when it is missing.
 */

const { state } = vi.hoisted(() => ({
  state: { viewer: 'stranger', admin: {} as object, game: {} as object, profileIncomplete: false },
}));
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({}),
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('@/i18n/navigation', () => ({
  Link: () => null,
  useRouter: () => ({}),
  redirect: ({ href }: { href: string }) => {
    throw new Error(`to ${href}`);
  },
}));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => state.viewer }));
vi.mock('@/lib/auth/profileGate', () => ({ isProfileIncomplete: async () => state.profileIncomplete }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => buildSupabaseMock([]) }));
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () =>
    buildSupabaseMock([], {}, {
      strictSingle: true,
      byTable: {
        users: [state.admin as QueryResult],
        games: [{ data: { courses: { name: 'Bane' }, tee_boxes: null }, error: null }],
        courses: [{ data: { name: 'Bane' }, error: null }],
      },
    }),
}));
vi.mock('@/lib/games/getGameWithPlayers', () => ({
  getGameWithPlayers: async () => ({
    game: {
      id: 'g1', name: 'Runde 1', status: 'active', course_id: 'c1', created_by: 'organiser', tournament_id: null, league_round_id: null,
      is_round_card: false, source_game_id: null, game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay', team_size: 1 },
      hole_from: 1, hole_to: 18, score_visibility: 'live', scheduled_tee_off_at: null, timezone: 'Europe/Oslo', prizes: null, tee_box: { name: 'Gul' }, ...state.game,
    },
    players: [{
      user_id: 'player', team_number: null, flight_number: 1, course_handicap: 10, tee_gender: 'mens', tee_box: null, accepted_at: '2026-12-01',
      // Delivered and withdrawn: the hole page and the delivery page send them on at once.
      submitted_at: '2027-01-01T10:00:00Z', withdrawn_at: '2027-01-01T10:00:00Z', approved_at: null, users: { name: 'Spiller', nickname: null, is_guest: false },
    }],
  }),
}));
vi.mock('./(home)/FinishGameCard', () => ({ FinishGameCard: () => null }));
vi.mock('./(home)/OrganiserGameView', () => ({ OrganiserGameView: () => null }));
vi.mock('./(home)/LiveFollowControl', () => ({ LiveFollowControl: () => null }));

import HomePage from './(home)/page';
import { ProfileGateStripe } from './(home)/ProfileGateStripe';
import ApprovePage from './approve/page';
import { GET as calendar } from './calendar/route';
import HolePage from './holes/[holeNumber]/page';
import LeaderboardHolesPage from './leaderboard/holes/page';
import LeaderboardPage from './leaderboard/page';
import ScorecardPage from './scorecard/page';
import SubmitPage from './submit/page';

const DOWN = { data: null, error: { message: 'nede' } };
const at = <P,>(params: P) => ({ params: Promise.resolve(params), searchParams: Promise.resolve({}) });
/** A cup group's scorecard sends whoever gets in on to the cup, so nothing has to be drawn. */
const CARD = { is_round_card: true, tournament_id: 'cup' };
const PLANNED = { status: 'scheduled', scheduled_tee_off_at: '2099-06-01T10:00:00Z' };

/** What the visitor gets: «page», «to <address>», «not found», or what went wrong. */
async function open(run: () => Promise<unknown>): Promise<string> {
  try {
    const answer = await run();
    return answer instanceof Response ? `status ${answer.status}` : 'page';
  } catch (err) {
    return (err as Error).message;
  }
}

const pages = [
  { page: 'the round', run: () => HomePage(at({ id: 'g1', locale: 'no' }) as never), game: { status: 'draft' }, player: 'page', organiser: 'page', failed: 'nede' },
  { page: 'a hole', run: () => HolePage(at({ id: 'g1', holeNumber: '3' })), game: {}, player: 'to /games/g1', organiser: 'to /games/g1', failed: 'nede' },
  { page: 'the scorecard', run: () => ScorecardPage(at({ id: 'g1' })), game: {}, player: 'page', organiser: 'to /games/g1', failed: 'nede' },
  { page: 'the delivery', run: () => SubmitPage(at({ id: 'g1' })), game: {}, player: 'to /games/g1', organiser: 'to /games/g1', failed: 'nede' },
  { page: 'the approval', run: () => ApprovePage(at({ id: 'g1' })), game: {}, player: 'page', organiser: 'to /games/g1', failed: 'nede' },
  { page: 'the board', run: () => LeaderboardPage(at({ id: 'g1' })), game: CARD, player: 'to /cup/cup', organiser: 'to /cup/cup', failed: 'nede' },
  { page: 'hole by hole', run: () => LeaderboardHolesPage(at({ id: 'g1' })), game: CARD, player: 'to /cup/cup', organiser: 'to /cup/cup', failed: 'nede' },
  {
    page: 'the calendar file',
    run: () => calendar(new Request('https://example.test/no/games/g1/calendar'), { params: Promise.resolve({ locale: 'no', id: 'g1' }) }),
    game: PLANNED, player: 'status 200', organiser: 'status 200', failed: 'status 503',
  },
];

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.assign(state, { viewer: 'stranger', admin: DOWN, profileIncomplete: false });
});

describe.each(pages)('$page, and the admin answer', ({ page, run, game, player, organiser, failed }) => {
  beforeEach(() => {
    state.game = game;
  });

  it('is missing, for someone who is not in the round: «prøv igjen»', async () => {
    expect(await open(run)).toBe(failed);
  });

  it.each([
    ['no', { data: { is_admin: false }, error: null }],
    ['no row', { data: null, error: null }],
  ])('is %s: the round does not exist for them', async (_answer, admin) => {
    state.admin = admin;
    expect(await open(run)).toBe(page === 'the calendar file' ? 'status 404' : 'not found');
  });

  it.each([
    ['a player', 'player', player],
    ['the organiser, who does not play', 'organiser', organiser],
  ])('is missing, for %s: they notice nothing', async (_who, viewer, answer) => {
    state.viewer = viewer;
    expect(await open(run)).toBe(answer);
  });
});

it.each([
  ['cannot be read', DOWN, false],
  ['is not finished', { data: { profile_completed_at: null, is_admin: false }, error: null }, true],
])('the profile %s: whether the round asks the player to fill it in', async (_what, profile, shown) => {
  Object.assign(state, { viewer: 'player', admin: profile, game: { status: 'draft' } });
  const page = await HomePage(at({ id: 'g1', locale: 'no' }) as never);
  expect(findElement(page, (element) => element.type === ProfileGateStripe) !== null).toBe(shown);
});
