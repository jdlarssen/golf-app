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
// Async server components, with their own tests; the DOM renderer cannot await
// them. What the page hands them is checked here.
const itemsProps = vi.fn();
vi.mock('./PreStartWithdrawItems', () => ({
  PreStartWithdrawItems: (props: unknown) => {
    itemsProps(props);
    return null;
  },
}));
const noticeProps = vi.fn();
vi.mock('./CaptainHasTeamNotice', () => ({
  CaptainHasTeamNotice: (props: unknown) => {
    noticeProps(props);
    return null;
  },
}));

import TrekkFraPage from './page';

const AGAIN = /kan du melde deg på igjen/;
const ORGANISER = /må arrangøren legge deg til igjen/;
const CAPTAIN = { blocked: false, unanswered: 0, marksRequest: true, guestNames: [] };

function game(over: Record<string, unknown> = {}) {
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
        signups_closed_at: null,
        signup_deadline: null,
        courses: { name: 'Byneset' },
        ...over,
      },
      error: null,
    },
    { data: { user_id: PLAYER }, error: null },
  ]);
}

const show = async () =>
  render(await TrekkFraPage({ params: Promise.resolve({ id: 'game-1' }), searchParams: Promise.resolve({}) }));

beforeEach(() => {
  vi.clearAllMocks();
  game();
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
    await show();
    expect(screen.queryAllByText(AGAIN)).toHaveLength(again);
    expect(screen.queryAllByText(ORGANISER)).toHaveLength(organiser);
    expect(itemsProps).toHaveBeenCalledWith({
      captain,
      guestNames: [],
      requestStays: after?.requestStays ?? null,
    });
  });

  it('nobody knows whether the player is a captain: no promise of any kind', async () => {
    captainMock.mockResolvedValue('unread');
    afterMock.mockResolvedValue({ requestStays: false, canSignUpAgain: true });
    await show();
    expect(screen.queryAllByText(AGAIN)).toHaveLength(0);
    expect(screen.queryAllByText(ORGANISER)).toHaveLength(0);
    expect(itemsProps).toHaveBeenCalledWith({ captain: null, guestNames: [], requestStays: null });
    // The server decides.
    expect(screen.getByTestId('withdraw-form')).toBeInTheDocument();
  });

  it.each([
    ['open signup', {}, {}, true],
    ['the signup is closed', { signups_closed_at: '2026-01-01T10:00:00Z' }, {}, false],
    ['the deadline has passed', { signup_deadline: '2026-01-01T10:00:00Z' }, {}, false],
    ['the round is in a cup', { tournament_id: 'cup' }, {}, false],
    ['the round was in a cup that is deleted', { is_round_card: true }, {}, false],
    ['a draft has no team page', { status: 'draft' }, {}, false],
    ["the captain's own request is closed", {}, { marksRequest: false }, false],
  ])('a captain with a team that said yes, %s: points at the team page: %s', async (_label, over, own, canEditTeam) => {
    game(over);
    captainMock.mockResolvedValue({ ...CAPTAIN, blocked: true, ...own });
    await show();
    expect(noticeProps).toHaveBeenCalledWith({ shortId: 'abc12345', canEditTeam });
    expect(screen.queryByTestId('withdraw-form')).toBeNull();
  });

  // The mock answers with every field, so what the page asks for is checked here.
  it('reads every field the signup closes by', async () => {
    captainMock.mockResolvedValue(null);
    afterMock.mockResolvedValue(null);
    await show();
    const columns = String(serverMock.__fromCalls.find((c) => c.method === 'select')!.args[0]).split(', ');
    expect(columns).toEqual(
      expect.arrayContaining(['signups_closed_at', 'signup_deadline', 'tournament_id', 'source_game_id', 'is_round_card']),
    );
  });
});
