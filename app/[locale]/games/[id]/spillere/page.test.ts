import { describe, expect, it, vi } from 'vitest';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { fetchScorecardReviewData } from '@/lib/games/scorecardReviewData';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
  getTranslations: async () => Object.assign((key: string) => key, { rich: (key: string) => key, has: () => true }),
}));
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
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => buildSupabaseMock([]) }));
vi.mock('@/lib/admin/auth', () => ({
  requireAdminOrCreator: async () => ({ userId: 'kari', isAdmin: false, isCreator: true }),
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
