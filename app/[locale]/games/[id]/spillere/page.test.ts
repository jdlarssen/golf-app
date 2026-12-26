import { describe, expect, it, vi } from 'vitest';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { fetchScorecardReviewData } from '@/lib/games/scorecardReviewData';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
  getTranslations: async () => Object.assign((key: string) => key, { rich: (key: string) => key, has: () => true }),
}));
const { role, matches } = vi.hoisted(() => ({ role: { isAdmin: false }, matches: { rows: null as { id: string }[] | null } }));
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () =>
    buildSupabaseMock([], {}, {
      byTable: {
        courses: [{ data: { name: 'Bogstad' }, error: null }],
        games: [{ data: null, error: null }],
        game_registration_requests: [{ data: null, error: null }],
      },
    }),
}));
// The matches may be somebody else's, so they are read with the service role.
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () =>
    buildSupabaseMock([], {}, {
      byTable: {
        games: [{ data: matches.rows, error: null }],
        game_players: [{ data: [{ user_id: 'u-1', team_number: 1 }, { user_id: 'u-out', team_number: null }], error: null }],
      },
    }),
}));
vi.mock('@/lib/admin/auth', () => ({
  requireAdminOrCreator: async () => ({ userId: 'kari', isAdmin: role.isAdmin, isCreator: true }),
}));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));
vi.mock('@/lib/games/broughtGuests', () => ({ readBroughtGuestsInGame: async () => [] }));
vi.mock('@/lib/games/scorecardReviewData', () => ({
  fetchScorecardReviewData: vi.fn(async () => ({ holes: [], scoresByHolder: new Map() })),
}));

import CreatorSpillerePage from './page';

const TEAM_BALL = [{ from: 1, to: 9, format: 'greensome_matchplay' }];
const card = (user_id: string, submitted: boolean) => ({
  user_id,
  team_number: 1,
  flight_number: 1,
  submitted_at: submitted ? '2026-12-25T10:00:00Z' : null,
  approved_at: null,
  withdrawn_at: null,
  users: { name: user_id, nickname: null, is_guest: false },
});

describe('the organiser\'s approval list on a round card with team ball (#3174)', () => {
  it('reads the cards per hole, so the captain\'s teammate gets the team\'s strokes', async () => {
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: {
        id: 'card-1',
        name: 'Gruppe 1',
        status: 'active',
        course_id: 'course-1',
        tournament_id: 'cup-1',
        require_peer_approval: true,
        game_mode: 'solo_strokeplay',
        mode_config: { kind: 'solo_strokeplay', team_size: 1, team_ball: TEAM_BALL },
        hole_from: 1,
        hole_to: 18,
      },
      players: [card('a-captain', false), card('u-mate', true)],
    } as never);

    await CreatorSpillerePage({ params: Promise.resolve({ id: 'card-1' }), searchParams: Promise.resolve({}) });

    expect(vi.mocked(fetchScorecardReviewData).mock.calls[0]![4]).toMatchObject({
      mode: { teamBall: TEAM_BALL },
      holderIds: ['u-mate'],
    });
  });
});

// On a scorecard every move on the start list is refused: the cup sets the flights.
describe('the link to the start list before the start, five players', () => {
  it.each([
    ['a scorecard', { is_round_card: true, tournament_id: 'cup-1' }, false],
    ['an ordinary round', {}, true],
  ])('%s', async (_what, links, shown) => {
    matches.rows = [];
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: {
        id: 'g-1', name: 'Gruppe 1', status: 'scheduled', course_id: 'course-1', tournament_id: null, is_round_card: false, source_game_id: null,
        require_peer_approval: false, game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay', team_size: 1 }, hole_from: 1, hole_to: 18, ...links,
      },
      players: ['a', 'b', 'c', 'd', 'e'].map((id) => card(id, false)),
    } as never);
    const page = await CreatorSpillerePage({ params: Promise.resolve({ id: 'g-1' }), searchParams: Promise.resolve({}) });
    const html = JSON.stringify(page, (key, value) => (key === '_owner' ? undefined : value));
    expect(html.includes('/startlista')).toBe(shown);
  });
});

// #3174: the host of a split cup day is an ordinary cup game that others read.
describe('«Styr spillere» for an admin, on a cup game before the start', () => {
  it.each([
    ['two matches read it: nobody is added or removed', [{ id: 'm1' }, { id: 'm2' }], 0],
    ['nobody reads it: both, as before', [], 1],
  ])('%s', async (_what, rows, times) => {
    role.isAdmin = true;
    matches.rows = rows;
    vi.mocked(getGameWithPlayers).mockResolvedValue({
      game: {
        id: 'host-1', name: 'Best ball', status: 'scheduled', course_id: 'course-1', tournament_id: 'cup-1', is_round_card: false,
        source_game_id: null, require_peer_approval: false, game_mode: 'best_ball',
        mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 }, hole_from: 10, hole_to: 18,
      },
      players: [card('u-1', false), card('u-out', false)],
    } as never);
    const page = await CreatorSpillerePage({ params: Promise.resolve({ id: 'host-1' }), searchParams: Promise.resolve({}) });
    const html = JSON.stringify(page, (key, value) => (key === '_owner' ? undefined : value));
    expect(html.split('/spillere/fjern/u-1').length - 1).toBe(times);
    expect(html.split('"candidates"').length - 1).toBe(times);
    // Signed up on the round without a side: can always be taken off here.
    expect(html.split('/spillere/fjern/u-out').length - 1).toBe(1);
  });
});
