import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeLocaleRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';

/**
 * Unit-tester for removePlayerFromGame (#1937).
 *
 *   - Cup-kamp + arrangør (ikke admin) → cup_roster_locked, ingen DELETE
 *   - Cup-kamp + global admin → DELETE kjøres, men ikke når kampen deler
 *     runde med andre (#3174)
 *   - Vanlig spill før start → DELETE + player_removed
 *   - Aktivt spill → roster_locked, ingen DELETE
 *   - DELETE som treffer 0 rader (RLS nektet) → db_players, ikke player_removed
 */

const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) =>
    redirectMock(arg),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'nb',
}));

const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidateTag: (...args: unknown[]) => revalidateTagMock(...args),
}));

let serverMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => serverMock,
}));

// The bundle is read, and a player outside its matches removed, with the
// service role (#3174). One queue covers both clients unless `bundle` splits it.
let adminMock: ReturnType<typeof buildSupabaseMock> | null = null;
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => adminMock ?? serverMock }));
vi.mock('@/lib/games/promoteWaitlist', () => ({ promoteWaitlist: async () => [] }));

let isAdmin = false;
vi.mock('@/lib/admin/auth', () => ({
  requireAdminOrCreator: async () => ({ userId: CREATOR_ID, isAdmin }),
}));

const CREATOR_ID = '11111111-1111-1111-1111-111111111111';
const GAME_ID = '22222222-2222-2222-2222-222222222222';
const PLAYER_ID = '33333333-3333-3333-3333-333333333333';
const TOURNAMENT_ID = '44444444-4444-4444-4444-444444444444';

function formWith(userId: string): FormData {
  const fd = new FormData();
  fd.set('user_id', userId);
  return fd;
}

async function runRemove(): Promise<string> {
  const { removePlayerFromGame } = await import('./actions');
  const err = await removePlayerFromGame(GAME_ID, formWith(PLAYER_ID)).catch(
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(RedirectError);
  return (err as RedirectError).url;
}

function deleteCalls(client = serverMock) {
  return client.__fromCalls.filter(
    (c) => c.table === 'game_players' && c.method === 'delete',
  );
}

/** A cup round before the start, the games that read it, and who plays them. */
function bundle(links: object, matches: { id: string }[], me: { team_number: number | null }, inMatches = [{ user_id: PLAYER_ID }], deleted: object[] = []) {
  serverMock = buildSupabaseMock([], {}, {
    byTable: {
      games: [{ data: { status: 'scheduled', tournament_id: TOURNAMENT_ID, ...links }, error: null }],
      game_players: [{ data: deleted, error: null }],
    },
  });
  adminMock = buildSupabaseMock([], {}, {
    byTable: {
      games: [
        // Asked for once or twice: to know the bundle, and to find the matches.
        ...(Object.keys(links).length > 0 ? [] : [{ data: matches, error: null }]),
        { data: matches, error: null },
      ],
      game_players: [
        { data: [{ user_id: PLAYER_ID, ...me }], error: null },
        ...(matches.length > 0 ? [{ data: inMatches, error: null }] : []),
        { data: deleted, error: null },
      ],
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  adminMock = null;
  isAdmin = false;
});

describe('removePlayerFromGame', () => {
  it.each([
    ['cannot be read', { data: null, error: { message: 'nede' } }, 'db_players'],
    ['is gone', { data: null, error: null }, 'not_found'],
  ])('the round %s: nobody is removed', async (_what, game, code) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    serverMock = buildSupabaseMock([game], {}, { strictSingle: true });
    expect(await runRemove()).toBe(`/games/${GAME_ID}/spillere?error=${code}`);
    expect(deleteCalls()).toHaveLength(0);
  });

  it('cup-kamp før start + arrangør → cup_roster_locked uten DELETE', async () => {
    serverMock = buildSupabaseMock([
      { data: { status: 'scheduled', tournament_id: TOURNAMENT_ID }, error: null },
      { data: [{ user_id: PLAYER_ID, team_number: 1 }], error: null },
      { data: [], error: null }, // no match reads this one
    ]);

    const url = await runRemove();

    expect(url).toBe(`/games/${GAME_ID}/spillere?error=cup_roster_locked`);
    expect(deleteCalls()).toHaveLength(0);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('cup-kamp før start + global admin → DELETE kjøres', async () => {
    isAdmin = true;
    serverMock = buildSupabaseMock([
      { data: { status: 'scheduled', tournament_id: TOURNAMENT_ID }, error: null },
      { data: [], error: null }, // no match reads this one
      { data: [{ user_id: PLAYER_ID }], error: null },
    ]);

    const url = await runRemove();

    // The players page the admin stood on, where the receipt is shown (#3174).
    expect(url).toBe(`/games/${GAME_ID}/spillere?status=player_removed`);
    expect(deleteCalls()).toHaveLength(1);
  });

  // #3174: the row would stay on the card or on its matches, and the round
  // could not start. A withdrawal in the cup covers them all.
  it.each([
    ['the card', { is_round_card: true }, [{ id: 'single-1' }], 1],
    ['a match on it', { source_game_id: 'card-1' }, [], 1],
    ['a match on it, moved to team 3 in the app,', { source_game_id: 'card-1' }, [], 3],
    ['the round others read', {}, [{ id: 'back-9' }], 1],
  ])('global admin on %s alone → cup_roster_locked uten DELETE', async (_what, links, matches, team) => {
    isAdmin = true;
    bundle(links, matches, { team_number: team });

    expect(await runRemove()).toBe(`/games/${GAME_ID}/spillere?error=cup_roster_locked`);
    expect(deleteCalls()).toHaveLength(0);
    expect(serverMock.__fromCalls.find((c) => c.method === 'select')?.args[0]).toMatch(/is_round_card.*source_game_id/);
  });

  it('the matches on the round can not be read → db_players uten DELETE', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    isAdmin = true;
    bundle({}, [], { team_number: null });
    adminMock = buildSupabaseMock([{ data: null, error: { message: 'timeout' } }]);
    expect(await runRemove()).toBe(`/games/${GAME_ID}/spillere?error=db_players`);
    expect(deleteCalls()).toHaveLength(0);
  });

  // A club member signed up on the round: no side, and in none of its matches.
  it.each([
    [false, 'the host', {}, [{ id: 'back-9' }]],
    [true, 'the host', {}, [{ id: 'back-9' }]],
    [false, 'the card', { is_round_card: true }, [{ id: 'single-1' }]],
  ])('a player outside the matches leaves (global admin: %s) %s', async (admin, _what, links, matches) => {
    isAdmin = admin;
    bundle(links, matches, { team_number: null }, [{ user_id: 'somebody-else' }], [{ user_id: PLAYER_ID }]);

    expect(await runRemove()).toBe(`/games/${GAME_ID}/spillere?status=player_removed`);
    // RLS lets no organiser delete a cup row (0178), and would match 0 rows.
    expect([deleteCalls(adminMock!), deleteCalls()].map((c) => c.length)).toEqual(admin ? [0, 1] : [1, 0]);
  });

  it('vanlig spill før start → DELETE + player_removed', async () => {
    serverMock = buildSupabaseMock([
      { data: { status: 'draft', tournament_id: null }, error: null },
      { data: [{ user_id: PLAYER_ID }], error: null },
    ]);

    const url = await runRemove();

    expect(url).toBe(`/games/${GAME_ID}/spillere?status=player_removed`);
    expect(deleteCalls()).toHaveLength(1);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it('aktivt spill → roster_locked uten DELETE', async () => {
    serverMock = buildSupabaseMock([
      { data: { status: 'active', tournament_id: null, game_mode: 'best_ball' }, error: null },
    ]);

    const url = await runRemove();

    expect(url).toBe(`/games/${GAME_ID}/spillere?error=roster_locked`);
    expect(deleteCalls()).toHaveLength(0);
  });

  it('DELETE som treffer 0 rader → db_players, ikke player_removed', async () => {
    serverMock = buildSupabaseMock([
      { data: { status: 'scheduled', tournament_id: null }, error: null },
      { data: [], error: null },
    ]);

    const url = await runRemove();

    expect(url).toBe(`/games/${GAME_ID}/spillere?error=db_players`);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  // #3199: the round started between the read and the delete. The organiser's
  // delete then hits 0 rows (0251); a global admin meets the trigger in 0282. A
  // format without withdrawals gets the sentence that does not advise one.
  it.each([
    ['best_ball', false, `/games/${GAME_ID}/spillere?error=roster_locked`],
    ['mini_cup', false, `/games/${GAME_ID}/spillere?error=game_locked`],
    ['mixed_round', false, `/games/${GAME_ID}/spillere?error=roster_locked`],
    ['mini_cup', true, `/games/${GAME_ID}/spillere?error=game_locked`],
  ])('%s som startet i mellomtiden, admin: %s → %s', async (game_mode, admin, url) => {
    isAdmin = admin;
    serverMock = buildSupabaseMock([
      { data: { status: 'scheduled', tournament_id: null, game_mode }, error: null },
      admin
        ? { data: null, error: { code: 'P0001', message: 'mini_cup_roster_locked' } }
        : { data: [], error: null },
      { data: { status: 'active' }, error: null },
    ]);

    expect(await runRemove()).toBe(url);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
});

// #2569 — forfall før start i et lag-format. Etter fjerningen leses laget på
// nytt, og statusen sier hva som skjedde: laget spiller kortere (lovlig, med
// handicapet regnet for de som er igjen), eller laget har for få og må fylles
// før runden kan starte.
describe('removePlayerFromGame — laget etter forfallet (#2569)', () => {
  const TEXAS_AT_4 = {
    kind: 'texas_scramble',
    team_size: 4,
    teams_count: 3,
    team_handicap_pct: 20,
  };
  const remaining = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ user_id: `left-${i}` }));

  it('Texas à 4: laget går fra 4 til 3 → player_removed_team_short med lag og antall', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { status: 'scheduled', tournament_id: null, game_mode: 'texas_scramble', mode_config: TEXAS_AT_4 },
        error: null,
      },
      { data: [{ user_id: PLAYER_ID, team_number: 2 }], error: null },
      { data: remaining(3), error: null },
    ]);

    const url = await runRemove();

    expect(url).toBe(`/games/${GAME_ID}/spillere?status=player_removed_team_short&team=2&count=3`);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it('Texas à 4: laget går fra 3 til 2 → player_removed_team_uneven', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { status: 'scheduled', tournament_id: null, game_mode: 'texas_scramble', mode_config: TEXAS_AT_4 },
        error: null,
      },
      { data: [{ user_id: PLAYER_ID, team_number: 2 }], error: null },
      { data: remaining(2), error: null },
    ]);

    expect(await runRemove()).toBe(
      `/games/${GAME_ID}/spillere?status=player_removed_team_uneven&team=2&count=2&missing=1`,
    );
  });

  it('shamble à 4: laget på 3 teller sine beste → player_removed_team_short_shamble', async () => {
    serverMock = buildSupabaseMock([
      {
        data: {
          status: 'scheduled',
          tournament_id: null,
          game_mode: 'shamble',
          mode_config: {
            kind: 'shamble',
            team_size: 4,
            teams_count: 2,
            shamble_variant: 'shamble',
            shamble_count: 2,
            shamble_scoring: 'net',
          },
        },
        error: null,
      },
      { data: [{ user_id: PLAYER_ID, team_number: 1 }], error: null },
      { data: remaining(3), error: null },
    ]);

    expect(await runRemove()).toBe(
      `/games/${GAME_ID}/spillere?status=player_removed_team_short_shamble&team=1&count=3`,
    );
  });

  it('best ball: paret står igjen med én → player_removed_team_uneven', async () => {
    serverMock = buildSupabaseMock([
      {
        data: {
          status: 'scheduled',
          tournament_id: null,
          game_mode: 'best_ball',
          mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
        },
        error: null,
      },
      { data: [{ user_id: PLAYER_ID, team_number: 2 }], error: null },
      { data: remaining(1), error: null },
    ]);

    expect(await runRemove()).toBe(
      `/games/${GAME_ID}/spillere?status=player_removed_team_uneven&team=2&count=1&missing=1`,
    );
  });

  it('Texas à 4: laget går fra 2 til 1 → det mangler to (missing=2)', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { status: 'scheduled', tournament_id: null, game_mode: 'texas_scramble', mode_config: TEXAS_AT_4 },
        error: null,
      },
      { data: [{ user_id: PLAYER_ID, team_number: 2 }], error: null },
      { data: remaining(1), error: null },
    ]);

    expect(await runRemove()).toBe(
      `/games/${GAME_ID}/spillere?status=player_removed_team_uneven&team=2&count=1&missing=2`,
    );
  });

  it('laget blir tomt → vanlig player_removed', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { status: 'scheduled', tournament_id: null, game_mode: 'texas_scramble', mode_config: TEXAS_AT_4 },
        error: null,
      },
      { data: [{ user_id: PLAYER_ID, team_number: 3 }], error: null },
      { data: [], error: null },
    ]);

    expect(await runRemove()).toBe(`/games/${GAME_ID}/spillere?status=player_removed`);
  });

  it('solo-format → vanlig player_removed, og laget leses ikke', async () => {
    serverMock = buildSupabaseMock([
      {
        data: {
          status: 'scheduled',
          tournament_id: null,
          game_mode: 'stableford',
          mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
        },
        error: null,
      },
      { data: [{ user_id: PLAYER_ID, team_number: null }], error: null },
    ]);

    expect(await runRemove()).toBe(`/games/${GAME_ID}/spillere?status=player_removed`);
    expect(
      serverMock.__fromCalls.filter((c) => c.table === 'game_players' && c.method === 'select'),
    ).toHaveLength(1);
  });

  it('lesingen av laget feiler → vanlig player_removed (fjerningen står)', async () => {
    serverMock = buildSupabaseMock([
      {
        data: { status: 'scheduled', tournament_id: null, game_mode: 'texas_scramble', mode_config: TEXAS_AT_4 },
        error: null,
      },
      { data: [{ user_id: PLAYER_ID, team_number: 2 }], error: null },
      { data: null, error: { message: 'boom' } },
    ]);

    expect(await runRemove()).toBe(`/games/${GAME_ID}/spillere?status=player_removed`);
  });
});

// Audit 2026-11-20: a delete RLS refuses (or one that finds nothing) answers
// `error: null` with 0 rows. The page must not say «invitasjonen er avbrutt».
describe('cancelGameInvitation — row check', () => {
  async function runCancel(): Promise<string> {
    const { cancelGameInvitation } = await import('./actions');
    const fd = new FormData();
    fd.set('invitation_id', 'inv-1');
    const err = await cancelGameInvitation(GAME_ID, fd).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RedirectError);
    return (err as RedirectError).url;
  }

  it('a delete that removed the invitation says invite_cancelled', async () => {
    isAdmin = false;
    serverMock = buildSupabaseMock([{ data: [{ id: 'inv-1' }], error: null }]);

    expect(await runCancel()).toBe(`/games/${GAME_ID}/spillere?status=invite_cancelled`);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it('a delete that removed 0 rows says cancel_failed', async () => {
    isAdmin = false;
    serverMock = buildSupabaseMock([{ data: [], error: null }]);

    expect(await runCancel()).toBe(`/games/${GAME_ID}/spillere?error=cancel_failed`);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
});
