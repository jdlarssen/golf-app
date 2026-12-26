import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * #2212: the invite card on `/login?invite=…` promises «X invited you to the
 * round Y». Once the round has started, logging in no longer puts the invitee
 * on the roster, so the card must disappear — same fail-closed figure as an
 * unknown token.
 */

let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

const TOKEN = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

function inviteRow(
  status: string,
  teeBox: { name: string } | null = { name: 'Gul' },
  links: object = { tournament_id: null, is_round_card: false, source_game_id: null },
) {
  return {
    data: {
      expires_at: '2100-01-01T00:00:00.000Z',
      inviter: { name: 'Kari', nickname: null },
      games: {
        id: 'game-1',
        name: 'E2E Fredagsrunden',
        game_mode: 'stableford',
        mode_config: { kind: 'stableford', team_size: 1 },
        scheduled_tee_off_at: null,
        timezone: 'Asia/Dubai',
        status,
        courses: { name: 'Bogstad' },
        tee_box: teeBox,
        ...links,
      },
    },
    error: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getInviteLoginContext — roster lock (#2212)', () => {
  it.each<[string, boolean]>([
    ['scheduled', true],
    ['active', false],
    ['finished', false],
    // #2445: a draft is hidden, so the card reads as an unknown token.
    ['draft', false],
  ])('%s round → card shown: %s', async (status, shown) => {
    adminMock = buildSupabaseMock([inviteRow(status)]);
    const { getInviteLoginContext } = await import('./getInviteLoginContext');

    const ctx = await getInviteLoginContext(TOKEN);

    if (shown) {
      expect(ctx).toMatchObject({ gameId: 'game-1', gameName: 'E2E Fredagsrunden' });
    } else {
      expect(ctx).toBeNull();
    }
  });
});

// #3174: the players of a cup round are set in the cup, so logging in gives no place.
describe('getInviteLoginContext: a round that cup matches read', () => {
  const CUP = { tournament_id: 'cup', is_round_card: false, source_game_id: null };
  it.each([
    ['a round that matches read', CUP, { data: [{ id: 'match' }], error: null }, false],
    ['the scorecard of a group', { ...CUP, is_round_card: true }, { data: [], error: null }, false],
    ['a match on another round', { ...CUP, source_game_id: 'round' }, { data: [], error: null }, false],
    ['an ordinary cup match', CUP, { data: [], error: null }, true],
    ['an ordinary game', { ...CUP, tournament_id: null }, { data: [], error: null }, true],
    ['a cup game whose matches could not be read', CUP, { data: null, error: { message: 'down' } }, false],
  ])('%s', async (_what, links, matches, shown) => {
    adminMock = buildSupabaseMock([inviteRow('scheduled', null, links), matches]);
    const { getInviteLoginContext } = await import('./getInviteLoginContext');
    expect((await getInviteLoginContext(TOKEN)) !== null).toBe(shown);
  });

  it('asks for what the rule reads', async () => {
    adminMock = buildSupabaseMock([inviteRow('scheduled')]);
    const { getInviteLoginContext } = await import('./getInviteLoginContext');
    await getInviteLoginContext(TOKEN);
    const select = adminMock.__fromCalls.find((c) => c.method === 'select')?.args[0];
    for (const column of ['tournament_id', 'is_round_card', 'source_game_id']) expect(select).toContain(column);
  });
});

describe('getInviteLoginContext — card fields (#2266)', () => {
  it('carries the mode config and the tee name', async () => {
    adminMock = buildSupabaseMock([inviteRow('scheduled')]);
    const { getInviteLoginContext } = await import('./getInviteLoginContext');

    const ctx = await getInviteLoginContext(TOKEN);

    expect(ctx).toMatchObject({
      modeConfig: { kind: 'stableford', team_size: 1 },
      teeName: 'Gul',
    });
  });

  it('carries the round\'s time zone (#3099)', async () => {
    adminMock = buildSupabaseMock([inviteRow('scheduled')]);
    const { getInviteLoginContext } = await import('./getInviteLoginContext');

    const ctx = await getInviteLoginContext(TOKEN);

    expect(ctx?.teeOffZone).toBe('Asia/Dubai');
  });

  it('a game without a tee box gives teeName null', async () => {
    adminMock = buildSupabaseMock([inviteRow('scheduled', null)]);
    const { getInviteLoginContext } = await import('./getInviteLoginContext');

    const ctx = await getInviteLoginContext(TOKEN);

    expect(ctx?.teeName).toBeNull();
  });
});
