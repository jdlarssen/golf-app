import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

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
vi.mock('./actions', () => ({ submitWithdraw: vi.fn() }));

let serverMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => serverMock }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => buildSupabaseMock([]) }));

async function open(status: string, mode: string, error?: string) {
  serverMock = buildSupabaseMock([
    {
      data: {
        id: GAME,
        name: 'Lørdagsrunden',
        short_id: 'abc',
        status,
        game_mode: mode,
        mode_config: { kind: mode },
        scheduled_tee_off_at: null,
        tournament_id: null,
        source_game_id: null,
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
});
