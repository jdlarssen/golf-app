import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

// Type C (#3192): which of the two sentences about coming back the page shows,
// and none when it does not know. What decides it is `afterWithdrawal`'s own test.

const PLAYER = '11111111-1111-4111-8111-111111111111';
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => PLAYER }));
vi.mock('@/i18n/navigation', () => ({ redirect: () => {} }));
vi.mock('./actions', () => ({ submitWithdraw: vi.fn() }));
let serverMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => serverMock }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));
const captainMock = vi.fn();
vi.mock('@/lib/games/teamCaptaincy', () => ({ captainWithdrawalState: () => captainMock() }));
vi.mock('@/lib/games/broughtGuests', () => ({
  readBroughtGuests: async () => ({ ok: true, guests: [] }),
  guestNamesOf: () => [],
}));
const afterMock = vi.fn();
vi.mock('@/lib/games/afterWithdrawal', () => ({ afterWithdrawal: () => afterMock() }));
vi.mock('@/components/sync/QueueGatedSubmitButton', () => ({ QueueGatedSubmitButton: () => null }));
// Async server component, with its own test; the DOM renderer cannot await it.
vi.mock('./PreStartWithdrawItems', () => ({ PreStartWithdrawItems: () => null }));

import TrekkFraPage from './page';

const AGAIN = /kan du melde deg på igjen/;
const ORGANISER = /må arrangøren legge deg til igjen/;
const CAPTAIN = { blocked: false, unanswered: 0, marksRequest: true, guestNames: [] };

beforeEach(() => {
  serverMock = buildSupabaseMock([
    {
      data: {
        id: 'game-1',
        name: 'Lørdagsrunden',
        short_id: 'abc12345',
        status: 'scheduled',
        game_mode: 'stableford',
        scheduled_tee_off_at: null,
        tournament_id: null,
        source_game_id: null,
        courses: { name: 'Byneset' },
      },
      error: null,
    },
    { data: { user_id: PLAYER }, error: null },
  ]);
});

describe('/games/[id]/trekk-fra before the start', () => {
  it.each([
    ['the player can sign up again', null, { requestStays: false, canSignUpAgain: true }, [1, 0]],
    ['the player cannot', null, { requestStays: true, canSignUpAgain: false }, [0, 1]],
    ['nobody knows', null, { requestStays: null, canSignUpAgain: null }, [0, 0]],
    ['a captain', CAPTAIN, null, [0, 1]],
  ])('%s', async (_label, captain, after, [again, organiser]) => {
    captainMock.mockResolvedValue(captain);
    afterMock.mockResolvedValue(after);
    render(
      await TrekkFraPage({ params: Promise.resolve({ id: 'game-1' }), searchParams: Promise.resolve({}) }),
    );
    expect(screen.queryAllByText(AGAIN)).toHaveLength(again);
    expect(screen.queryAllByText(ORGANISER)).toHaveLength(organiser);
  });
});
