import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MIXED_ROUND_READY_SETUPS } from '@/lib/games/mixedRound';
import { withdrawSelf } from '@/lib/games/withdrawSelf';
import { buildSupabaseMock } from '@/tests/serverActionMocks';
import { submitWithdraw } from './actions';

// Type C (#3199): a player whose withdrawal is refused because the round has
// started is told so on the page the refusal lands on, instead of being sent
// back without a word.
const ME = '11111111-1111-1111-1111-111111111111';
const GAME = '33333333-3333-3333-3333-333333333333';

vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => ME }));
vi.mock('@/i18n/navigation', () => ({
  redirect: ({ href }: { href: string }) => {
    throw new Error(`redirect ${href}`);
  },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
  notFound: () => {
    throw new Error('404');
  },
}));
vi.mock('@/lib/games/withdrawSelf', () => ({ withdrawSelf: vi.fn(), undoSelfWithdraw: vi.fn() }));
vi.mock('@/components/sync/QueueGatedSubmitButton', () => ({
  QueueGatedSubmitButton: () => <button type="submit" data-testid="withdraw-submit" />,
}));

let serverMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => serverMock }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () =>
    buildSupabaseMock([], {}, {
      byTable: {
        scores: [{ data: scores, error: null }],
        game_players: [{ data: FOUR, error: null }],
        course_holes: [{ data: COURSE_HOLES, error: null }],
      },
    }),
}));
const FOUR = [ME, 'other', 'third', 'fourth'].map((user_id, i) => ({
  user_id, team_number: i + 1, withdrawn_at: null, submitted_at: null, users: { name: user_id, nickname: null },
}));
const COURSE_HOLES = Array.from({ length: 18 }, (_, i) => ({
  hole_number: i + 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: i + 1,
}));
let scores: unknown[] = [];

async function open(status: string, mode: string, error?: string) {
  serverMock = buildSupabaseMock([
    {
      data: {
        id: GAME,
        name: 'Lørdagsrunden',
        short_id: 'abc',
        status,
        game_mode: mode,
        mode_config: mode === 'mixed_round' ? MIXED_ROUND_READY_SETUPS.three_by_six : { kind: mode },
        scheduled_tee_off_at: null,
        tournament_id: null,
        source_game_id: null,
        course_id: 'c1',
        hole_from: 1,
        hole_to: 18,
        courses: null,
      },
      error: null,
    },
    { data: { user_id: ME }, error: null },
  ]);
  const { default: Page } = await import('./page');
  return Page({ params: Promise.resolve({ id: GAME }), searchParams: Promise.resolve({ error }) });
}

describe('/games/[id]/trekk-fra once the round has started', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['active', 'mini_cup'],
    ['finished', 'mini_cup'],
    ['finished', 'stableford'],
  ])('refused in a round that is %s (%s): the page says why', async (status, mode) => {
    render(await open(status, mode, 'game_locked'));
    expect(screen.getByTestId('withdraw-locked').textContent).toBe(
      'Spillet er i gang eller ferdig. Du kan ikke trekke deg nå.',
    );
  });

  it('without a refusal the player goes to the round, as before', async () => {
    await expect(open('active', 'mini_cup')).rejects.toThrow(`redirect /games/${GAME}`);
  });

  it.each(['stableford', 'mixed_round'])('a player who can withdraw (%s), in a reopened round say, reads no refusal', async (mode) => {
    render(await open('active', mode, 'game_locked'));
    expect(screen.getByTestId('withdraw-submit')).toBeTruthy();
    expect(screen.queryByText('Spillet er i gang eller ferdig. Du kan ikke trekke deg nå.')).toBeNull();
  });

  // #3209: the points stand through the player's last hole with a score.
  it('in Byttelag it says where the points end, and which holes lack a score', async () => {
    scores = [
      { user_id: ME, hole_number: 1, strokes: 4 },
      { user_id: 'other', hole_number: 3, strokes: 5 },
    ];
    render(await open('active', 'mixed_round'));
    expect(screen.getByText(/Poengene til og med hull 1 står\. Du får ingen poeng for hullene etter det\./)).toBeInTheDocument();
    expect(screen.getByTestId('withdraw-missing-scores')).toHaveTextContent('Du mangler score på hull 2–3.');
    expect(screen.queryByText('Scorene dine teller ikke i rangeringen')).toBeNull();
  });

  // The way from the rule's answer to the page above.
  it.each([
    ['game_locked', 'game_locked'],
    ['db_error', 'withdraw_failed'],
  ] as const)('the rule answers %s → the player lands here with %s', async (answer, code) => {
    serverMock = buildSupabaseMock([]);
    serverMock.auth.getUser.mockResolvedValue({ data: { user: { id: ME } }, error: null });
    vi.mocked(withdrawSelf).mockResolvedValue({ ok: false, error: answer });
    const form = new FormData();
    form.set('gameId', GAME);
    await expect(submitWithdraw(form)).rejects.toThrow(`redirect /games/${GAME}/trekk-fra?error=${code}`);
    expect(withdrawSelf).toHaveBeenCalledWith(GAME, ME);
  });
});
