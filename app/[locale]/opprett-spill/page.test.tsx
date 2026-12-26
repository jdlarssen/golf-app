import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MIXED_ROUND_READY_SETUPS } from '@/lib/games/mixedRound';
import { getGameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

// #3209: the web cannot set up Byttelag, so neither «Revansje?» nor «Som sist»
// may open the wizard on such a round.
const ME = '11111111-1111-1111-1111-111111111111';
const GAME = '33333333-3333-3333-3333-333333333333';

vi.mock('@/app/[locale]/admin/games/new/GameWizard', () => ({ GameWizard: () => null }));
vi.mock('@/app/[locale]/admin/games/new/actions', () => ({ createGameDraft: vi.fn(), createAndPublishGame: vi.fn() }));
vi.mock('@/lib/games/getCreateGamePlayerRoster', () => ({ getCreateGamePlayerRoster: vi.fn() }));
vi.mock('@/lib/wizard/getWizardMountData', () => ({ getOrganiserWizardMountData: vi.fn() }));
vi.mock('@/lib/games/guestOwnership', () => ({ findForeignGuestIds: async () => new Set() }));
vi.mock('@/lib/formats/getFormatsForIntent', () => ({ getFormatsForIntent: async () => [] }));
vi.mock('@/lib/admin/auth', () => ({ getRoleContext: async () => ({ isAdmin: false }) }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({ getGameWithPlayers: vi.fn() }));

let server: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => server }));
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () =>
    buildSupabaseMock([
      {
        data: {
          hcp_allowance_pct: 100,
          registration_mode: 'invite_only',
          registration_type: 'solo',
          let_friends_skip_gate: false,
          evening_reminder: false,
        },
        error: null,
      },
    ]),
}));

type FormProps = { initialValues: Record<string, unknown>; stepOneLead?: ReactElement<{ offer: Promise<unknown> }> };

/** What the page hands the wizard. */
async function open(mode: string, params: Record<string, string>): Promise<FormProps> {
  vi.mocked(getGameWithPlayers).mockResolvedValue({
    game: {
      id: GAME,
      name: 'Lørdagsrunden',
      status: 'finished',
      tournament_id: null,
      league_round_id: null,
      group_id: null,
      course_id: 'c1',
      tee_box_id: 't1',
      tee_box: { name: 'Gul' },
      game_mode: mode,
      mode_config: mode === 'mixed_round' ? MIXED_ROUND_READY_SETUPS.three_by_six : { kind: mode, team_size: 1 },
    },
    players: [{ user_id: ME, team_number: 1, flight_number: 1, users: { name: 'Ola', nickname: null } }],
  } as never);
  const { default: Page } = await import('./page');
  const page = (await Page({ searchParams: Promise.resolve(params) })) as ReactElement<{
    children: ReactElement<{ children: ReactElement<FormProps> }>;
  }>;
  return page.props.children.props.children.props;
}

beforeEach(() => {
  // The newest finished round, then its course.
  server = buildSupabaseMock([
    { data: { id: GAME }, error: null },
    { data: { name: 'Bjørkli' }, error: null },
  ]);
  server.auth.getUser.mockResolvedValue({ data: { user: { id: ME } }, error: null });
});

describe('a round of Byttelag is not repeated on the web', () => {
  it.each(['fra', 'sist'])('?%s= opens the blank wizard', async (param) => {
    expect((await open('mixed_round', { [param]: GAME })).initialValues).not.toHaveProperty('game_mode');
  });

  it('there is no «Som sist» card', async () => {
    expect(await (await open('mixed_round', {})).stepOneLead?.props.offer).toBeNull();
  });
});

describe('any other round still is', () => {
  it('?fra= fills in the format', async () => {
    expect((await open('stableford', { fra: GAME })).initialValues).toMatchObject({ game_mode: 'stableford' });
  });

  it('and it is on the «Som sist» card', async () => {
    expect(await (await open('stableford', {})).stepOneLead?.props.offer).toMatchObject({ gameId: GAME });
  });
});
