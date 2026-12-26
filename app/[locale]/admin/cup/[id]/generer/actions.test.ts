import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildSupabaseMock,
  makeRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';
import { generateSplitDayPlan, type PlannedMatch } from '@/lib/cup/cupPairing';
import type { CupBatchMatch } from '@/lib/cup/insertCupMatches';
import {
  MAX_PERSONAL_CUP_MATCHES,
  MAX_PERSONAL_CUP_PLAYERS,
} from '@/lib/cup/limits';

/**
 * Unit tests for createCupMatchesFromPlan — the batch cup-match creator (#219,
 * #1472).
 *
 * #1472: bane/tee/tee-off/best-ball leses server-side fra den LAGREDE planen
 * (`tournament_plans`), ikke lenger fra klient-payloaden. Input er nå kun
 * `{ tournamentId, matches }`.
 *
 * DB sequence for the happy path (N matches), all via the request client:
 *   1. requireAdmin → auth.getUser + users.select(is_admin…).single
 *   2. tournaments.select(...).eq.maybeSingle — status gate + allowance defaults
 *   3. tournament_plans.select(...).eq.maybeSingle — bane/tee/tee-off/best-ball
 *   4. tee_boxes.select(...).eq.maybeSingle — re-valider tee mot bane + arkivert
 *   5. games.insert([...]).select('id') and game_players.insert([...]), first for the
 *      matches that own a scorecard, then for those that read one (#3174)
 *   6. redirect
 *
 * #1628: roster-lesingen (`users.select('id, gender, hcp_index')`) ligger IKKE
 * lenger i denne køen — den går via admin-klienten (se `adminUserRows`).
 */

const redirectMock = makeRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: ({ href }: { href: string }) => redirectMock(href),
}));
// requireAdminOrClubAdminOfCup (lib/admin/auth) still redirects via
// next/navigation — both mocks must feed the same redirectMock.
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
}));

vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
  refresh: vi.fn(),
}));

import { refresh } from 'next/cache';

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));

// #524: the gate (requireAdminOrClubAdminOfCup) + member-guardrail use the admin
// client. Default group_id=null → frittstående (gate falls to requireAdmin on the
// request-scoped mock, unchanged). Set adminCupGroupId to exercise the club path.
// #1441: adminCupCreatedBy supports requireAdminOrTournamentCreator's
// created_by check — needed to reach the non-admin personal-cup cap-check
// branch in createCupMatchesFromPlan (default null keeps the existing
// non-admin-redirects-to-/ tests unchanged: created_by null never matches a
// real userId).
// #1628: roster-lesingen (tee_gender + hcp_index) flyttet fra request-klienten
// til admin-klienten — `hcp_index` er input til greensomens auto-forslag, og en
// klubb-admin ser ikke fremmede users-rader under RLS. Defaulten dekker alle
// fikstur-spillerne i fila (A1–B3 + p1–p4); tester som bryr seg om tallene
// setter `adminUserRows` selv.
type AdminUserRow = { id: string; gender: string | null; hcp_index: number };
const DEFAULT_USER_ROWS: AdminUserRow[] = [
  { id: 'A1', gender: 'mens', hcp_index: 10 },
  { id: 'A2', gender: 'mens', hcp_index: 10 },
  { id: 'A3', gender: 'ladies', hcp_index: 10 },
  { id: 'B1', gender: 'mens', hcp_index: 10 },
  { id: 'B2', gender: 'mens', hcp_index: 10 },
  { id: 'B3', gender: 'mens', hcp_index: 10 },
  { id: 'p1', gender: 'mens', hcp_index: 5 },
  { id: 'p2', gender: 'mens', hcp_index: 10 },
  { id: 'p3', gender: 'mens', hcp_index: 6 },
  { id: 'p4', gender: 'mens', hcp_index: 11 },
];

let adminCupGroupId: string | null = null;
let adminMemberIds: string[] = [];
// The cup's list. Everyone in the matches stands on it, unless a test says otherwise.
let adminParticipantIds: string[] = [];
let adminParticipantsError: unknown = null;
let adminMembersError: unknown = null;
let adminCupCreatedBy: string | null = null;
let adminUserRows: AdminUserRow[] = DEFAULT_USER_ROWS;
// #1718: lesefeilen på profilene skal stoppe genereringen. Mutabel så én test
// kan bryte nettopp det kallet; default null holder alle andre tester uendret.
let adminUserRowsError: unknown = null;
// #1810: cap-vakta i den personlige ikke-admin-grenen teller eksisterende
// matcher (`games`) og deltakere (`game_players`) via admin-klienten. De to
// lesingene trengte egne grener for å (a) kunne returnere rader og (b) ha en
// error-kanal — den generiske fallback-en under har ingen av delene, og
// `game_players`-lesingen bruker `.in()`, som fallback-en ikke tilbyr.
// Defaultene (tomme rader, ingen feil) matcher det fallback-en effektivt ga
// (`data` undefined → `?? []`), så eksisterende tester er uendret.
let adminExistingGameRows: { id: string; source_game_id: string | null }[] = [];
let adminExistingGamesError: unknown = null;
let adminGamesCountError: unknown = null;
let adminExistingPlayerRows: { user_id: string }[] = [];
let adminExistingPlayersError: unknown = null;
// #1884: åpnede, ikke-avdekkede uttaks-økter teller mot match-taket sammen med
// `games` — de er kamper som ER lovet. Tom som default, så alle eldre tester
// oppfører seg nøyaktig som før. Tellingen henter alle cupens økter og lar
// `sumPendingLineupSlots` filtrere på `revealed_at` (#2222), så mocken svarer
// på `eq` og radene bærer stempelet.
let adminPendingLineupRows: { slot_count: number; revealed_at: string | null }[] = [];
let adminPendingLineupError: unknown = null;
// #2567: the matches must be written through the request client, so RLS and
// the triggers check every row. Any insert through the admin client lands
// here, and the #2567 test asserts it never happens.
const adminInsertSpy = vi.fn();
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => ({
    from: (table: string) => {
      if (table === 'games') {
        return {
          // The count (`head`) and the cap's rows are two reads, each with its own error.
          select: (_columns: string, options?: { head?: boolean }) => ({
            // `.eq('tournament_id').eq('is_round_card', false)` (#3174).
            eq: () => ({
              eq: async () =>
                options?.head
                  ? {
                      data: null,
                      count: adminGamesCountError ? null : adminExistingGameRows.length,
                      error: adminGamesCountError,
                    }
                  : {
                      data: adminExistingGamesError ? null : adminExistingGameRows,
                      count: null,
                      error: adminExistingGamesError,
                    },
            }),
          }),
          insert: (rows: unknown) => {
            adminInsertSpy(table, rows);
            return {
              select: () => ({
                single: async () => ({ data: { id: 'admin-game' }, error: null }),
              }),
            };
          },
        };
      }
      if (table === 'cup_lineup_sessions') {
        return {
          select: () => ({
            eq: async () => ({
              data: adminPendingLineupError ? null : adminPendingLineupRows,
              error: adminPendingLineupError,
            }),
          }),
        };
      }
      if (table === 'game_players') {
        return {
          select: () => ({
            in: async () => ({
              data: adminExistingPlayersError ? null : adminExistingPlayerRows,
              error: adminExistingPlayersError,
            }),
          }),
          insert: async (rows: unknown) => {
            adminInsertSpy(table, rows);
            return { data: null, error: null };
          },
        };
      }
      if (table === 'users') {
        return {
          select: () => ({
            in: async () => ({
              data: adminUserRowsError ? null : adminUserRows,
              error: adminUserRowsError,
            }),
          }),
        };
      }
      if (table === 'group_members') {
        return {
          select: () => ({
            eq: async () => ({
              data: adminMembersError ? null : adminMemberIds.map((id) => ({ user_id: id })),
              error: adminMembersError,
            }),
          }),
        };
      }
      // The cup's list, and whether an outsider is a guest on it (#3174). Nobody is here.
      if (table === 'tournament_participants') {
        const rows = adminParticipantIds.map((user_id) => ({ user_id, users: { is_guest: false, deleted_at: null } }));
        return {
          select: () => ({
            eq: async () => ({ data: adminParticipantsError ? null : rows, error: adminParticipantsError }),
          }),
        };
      }
      // tournaments group_id/created_by lookup (gate). #1441: the personal-
      // cup cap-check's `games`/`game_players` count queries used to land here
      // too; #1810 gave them dedicated branches above (rows + error channel).
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { group_id: adminCupGroupId, created_by: adminCupCreatedBy },
              error: null,
            }),
          }),
        }),
      };
    },
  }),
}));

function setUser(id: string | null) {
  (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: id ? { id, email: `${id}@x.no` } : null },
  });
}

/** The rows the action wrote, across all its inserts, in the order it wrote them. */
function insertedRows(table: 'games' | 'game_players'): Record<string, unknown>[] {
  return supabaseMock.__fromCalls
    .filter((c) => c.table === table && c.method === 'insert')
    .flatMap((c) => c.args[0] as Record<string, unknown>[]);
}

function lastRedirect(): string | undefined {
  return redirectMock.mock.calls.at(-1)?.[0];
}

function plan(): PlannedMatch[] {
  return [
    {
      id: 'foursomes_matchplay-1',
      format: 'foursomes_matchplay',
      label: 'Foursome 1',
      side1: ['A1', 'A2'],
      side2: ['B1', 'B2'],
    },
    {
      id: 'singles_matchplay-1',
      format: 'singles_matchplay',
      label: 'Singel 1',
      side1: ['A3'],
      side2: ['B3'],
    },
  ];
}

// #1472: input er kun cup-id + matcher (bane/tee/tee-off/best-ball leses fra
// planen server-side).
const baseInput = () => ({
  tournamentId: 'cup-1',
  matches: plan(),
  expectedExisting: 0,
});

const draftCup = {
  name: 'Tørny Cup',
  status: 'draft',
  fourball_allowance_pct: 85,
  foursomes_allowance_pct: 50,
};

// #1472: den lagrede planens rad. Bane/tee 'course-1'/'tee-1' matcher det de
// gamle testene sendte som input; tee-off/best-ball default NULL.
const planResult = (
  overrides: Partial<{
    course_id: string | null;
    tee_box_id: string | null;
    scheduled_tee_off_at: string | null;
    best_ball_allowance_pct: number | null;
  }> = {},
) => ({
  data: {
    course_id: 'course-1',
    tee_box_id: 'tee-1',
    scheduled_tee_off_at: null,
    best_ball_allowance_pct: null,
    ...overrides,
  },
  error: null,
});

// tee_boxes re-valideringsraden: teen tilhører banen og er ikke arkivert.
const teeResult = (
  overrides: Partial<{ course_id: string | null; archived_at: string | null }> = {},
) => ({
  data: { course_id: 'course-1', archived_at: null, ...overrides },
  error: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  adminCupGroupId = null;
  adminMemberIds = [];
  adminParticipantIds = DEFAULT_USER_ROWS.map((u) => u.id);
  adminParticipantsError = null;
  adminMembersError = null;
  adminCupCreatedBy = null;
  adminPendingLineupRows = [];
  adminPendingLineupError = null;
  adminUserRows = DEFAULT_USER_ROWS;
  adminUserRowsError = null;
  adminExistingGameRows = [];
  adminExistingGamesError = null;
  adminGamesCountError = null;
  adminExistingPlayerRows = [];
  adminExistingPlayersError = null;
  adminInsertSpy.mockReset();
});

describe('createCupMatchesFromPlan — authz', () => {
  it('non-admin: redirects to / (requireAdmin gate)', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: false }, error: null }]);
    setUser('user-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    await expect(createCupMatchesFromPlan(baseInput())).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/');
  });

  it('not logged in: redirects to /login', async () => {
    supabaseMock = buildSupabaseMock([]);
    setUser(null);
    const { createCupMatchesFromPlan } = await import('./actions');
    await expect(createCupMatchesFromPlan(baseInput())).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/login');
  });
});

describe('createCupMatchesFromPlan — status gate', () => {
  it('non-draft cup: returns { error: not_draft } without inserting', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { ...draftCup, status: 'active' }, error: null },
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'not_draft',
    });
    expect(
      supabaseMock.__fromCalls.some(
        (c) => c.table === 'games' && c.method === 'insert',
      ),
    ).toBe(false);
  });

  it('missing tournament: returns { error: not_found }', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: null, error: null },
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'not_found',
    });
  });

  it('empty plan: returns { error: no_matches }', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    expect(
      await createCupMatchesFromPlan({ ...baseInput(), matches: [] }),
    ).toEqual({ error: 'no_matches' });
  });
});

describe('createCupMatchesFromPlan — plan lookup (#1472)', () => {
  it('no plan row: returns { error: missing_plan } without inserting', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      { data: null, error: null }, // tournament_plans → ingen rad
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'missing_plan',
    });
    expect(
      supabaseMock.__fromCalls.some(
        (c) => c.table === 'games' && c.method === 'insert',
      ),
    ).toBe(false);
  });

  it('plan tee archived / on another course: returns { error: plan_tee }', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      planResult(),
      teeResult({ archived_at: '2026-01-01T00:00:00Z' }), // teen er arkivert nå
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'plan_tee',
    });
    expect(
      supabaseMock.__fromCalls.some(
        (c) => c.table === 'games' && c.method === 'insert',
      ),
    ).toBe(false);
  });
});

/**
 * #1718: profil-lesingen svelget `error`. Et tomt kart ga stille 'mens'-tee og
 * hcpIndex 0 for ALLE spillere i batchen — feil tee-sett og feil greensome-
 * forslag, uten et eneste synlig tegn. Lesingen skal nå stoppe genereringen.
 */
describe('createCupMatchesFromPlan — profil-lesing (#1718)', () => {
  it('users-lesingen feiler: returnerer profile_read_failed uten å inserte noe', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      planResult(),
      teeResult(),
    ]);
    adminUserRowsError = { message: 'profiles boom' };
    setUser('admin-1');

    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'profile_read_failed',
    });

    expect(
      supabaseMock.__fromCalls.some(
        (c) =>
          (c.table === 'games' || c.table === 'game_players') &&
          c.method === 'insert',
      ),
      'ingenting skrevet — feilen kommer før første insert',
    ).toBe(false);
    expect(redirectMock).not.toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalledWith(
      // #1884: skrivingen flyttet til `lib/cup/insertCupMatches` og logger
      // under sitt eget navn — samme `[cup]`-prefiks som før for Vercel-søk.
      '[cup] insertCupMatches profile read failed',
      expect.objectContaining({ error: { message: 'profiles boom' } }),
    );
    errSpy.mockRestore();
  });
});

describe('createCupMatchesFromPlan — happy path', () => {
  function happyQueue() {
    return [
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      planResult(),
      teeResult(),
      { data: [{ id: 'game-1' }, { id: 'game-2' }], error: null }, // games
      { data: null, error: null }, // game_players
    ];
  }

  it('inserts one game per match with its players, then redirects', async () => {
    supabaseMock = buildSupabaseMock(happyQueue());
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    await expect(createCupMatchesFromPlan(baseInput())).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/admin/cup/cup-1?status=matches_generated');

    expect(insertedRows('games')).toHaveLength(2);
    expect(insertedRows('game_players')).toHaveLength(6); // 2v2 + 1v1
  });

  it('first match game row: scheduled status, format, label, mode_config + cup FK; bane/tee from plan', async () => {
    supabaseMock = buildSupabaseMock(happyQueue());
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    await expect(createCupMatchesFromPlan(baseInput())).rejects.toBeInstanceOf(
      RedirectError,
    );

    const firstGame = insertedRows('games')[0];
    expect(firstGame.status).toBe('scheduled');
    expect(firstGame.game_mode).toBe('foursomes_matchplay');
    expect(firstGame.tournament_id).toBe('cup-1');
    expect(firstGame.tournament_match_label).toBe('Foursome 1');
    expect(firstGame.created_by).toBe('admin-1');
    // #1472: bane/tee kommer fra planen, ikke fra input.
    expect(firstGame.course_id).toBe('course-1');
    expect(firstGame.tee_box_id).toBe('tee-1');
    expect(firstGame.mode_config).toEqual({
      kind: 'foursomes_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 50,
      // #2941 (F17): every new cup match gives the higher par extra strokes.
      par_strokes: 'difference',
    });
  });

  it('singles match game row: mode_config has no allowance', async () => {
    supabaseMock = buildSupabaseMock(happyQueue());
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    await expect(createCupMatchesFromPlan(baseInput())).rejects.toBeInstanceOf(
      RedirectError,
    );

    const singlesGame = insertedRows('games')
      .find((row) => row.game_mode === 'singles_matchplay')!;
    // Audit 2026-11-20: a new cup singles match carries the difference rule.
    expect(singlesGame.mode_config).toEqual({
      kind: 'singles_matchplay',
      team_size: 1,
      match_strokes: 'difference',
      par_strokes: 'difference',
    });
  });

  // #641: the insert previously set `status: 'active'` — a column game_players
  // does not have — so PostgREST rejected every match's player insert and cup
  // generation created 0 players. It also set team_number without
  // flight_number, which trips game_players_team_flight_consistency. The
  // corrected payload: no `status`, flight_number 1 (one match = one group),
  // team_number 1/2, accepted_at set (admin-generated = immediately active).
  it('game_players rows: no status column, flight_number 1, team_number 1/2, accepted, tee_gender', async () => {
    supabaseMock = buildSupabaseMock(happyQueue());
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    await expect(createCupMatchesFromPlan(baseInput())).rejects.toBeInstanceOf(
      RedirectError,
    );

    const firstPlayers = insertedRows('game_players').slice(0, 4);
    expect(firstPlayers).toHaveLength(4);
    // The non-existent `status` column must never be sent again.
    expect(firstPlayers.every((r) => !('status' in r))).toBe(true);
    // flight_number satisfies team_flight_consistency for team_number 1/2.
    expect(firstPlayers.every((r) => r.flight_number === 1)).toBe(true);
    // Admin-generated → immediately active (accepted_at is a non-null ISO string).
    expect(firstPlayers.every((r) => typeof r.accepted_at === 'string')).toBe(true);
    expect(firstPlayers.every((r) => r.game_id === insertedRows('games')[0].id)).toBe(true);
    const a1 = firstPlayers.find((r) => r.user_id === 'A1')!;
    expect(a1.team_number).toBe(1);
    expect(a1.tee_gender).toBe('mens');
    const b1IsTeam2 = firstPlayers.find((r) => r.user_id === 'B1')!;
    expect(b1IsTeam2.team_number).toBe(2);
    // #1053: the ladies-fixture player (A3, match 2) must get the ladies tee —
    // teeGenderOf compared against 'female' (a value user_gender never had)
    // and silently mapped every player to 'mens'.
    const allPlayers = insertedRows('game_players');
    expect(allPlayers.find((r) => r.user_id === 'A3')?.tee_gender).toBe('ladies');
  });
});

describe('createCupMatchesFromPlan — writes on the organiser\'s own client (#2567)', () => {
  // A guard, not the red proof: the bug lived in the database trigger and is
  // shown red/green in supabase/tests/game_players_cup_league_eligibility_test.sql.
  // This locks the choice that the fix keeps every write on the request
  // client, so a later "fix" that switches to the admin client goes red here.
  it('personlig cup, ikke-admin arrangør: games og game_players går via request-klienten, ikke admin-klienten (#2567)', async () => {
    adminCupCreatedBy = 'user-1'; // ikke-admin passerer som cupens egen skaper
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null },
      { data: draftCup, error: null },
      planResult(),
      teeResult(),
      { data: [{ id: 'game-1' }, { id: 'game-2' }], error: null }, // games
      { data: null, error: null }, // game_players
    ]);
    setUser('user-1');

    const { createCupMatchesFromPlan } = await import('./actions');
    await expect(createCupMatchesFromPlan(baseInput())).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe('/admin/cup/cup-1?status=matches_generated');

    expect(insertedRows('games')).toHaveLength(2);
    expect(insertedRows('game_players')).toHaveLength(6); // 2v2 + 1v1
    expect(adminInsertSpy).not.toHaveBeenCalled();
  });
});

describe('createCupMatchesFromPlan — klubb-cup (#524)', () => {
  it('club cup, all players members: games get group_id + redirects to klubb-route', async () => {
    adminCupGroupId = 'club-1';
    adminMemberIds = ['A1', 'A2', 'A3', 'B1', 'B2', 'B3'];
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { ...draftCup, group_id: 'club-1' }, error: null },
      planResult(),
      teeResult(),
      { data: [{ id: 'game-1' }, { id: 'game-2' }], error: null }, // games
      { data: null, error: null }, // game_players
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    await expect(createCupMatchesFromPlan(baseInput())).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe(
      '/klubber/club-1/cup/cup-1?status=matches_generated',
    );
    const firstGame = insertedRows('games')[0];
    expect(firstGame.group_id).toBe('club-1');
  });

  it('club cup, a player is not a member: returns { error: not_members } without inserting', async () => {
    adminCupGroupId = 'club-1';
    adminMemberIds = ['A1', 'A2', 'A3', 'B1', 'B2']; // B3 mangler
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { ...draftCup, group_id: 'club-1' }, error: null },
      planResult(),
      teeResult(),
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'not_members',
    });
    expect(
      supabaseMock.__fromCalls.some(
        (c) => c.table === 'games' && c.method === 'insert',
      ),
    ).toBe(false);
  });
});

describe('createCupMatchesFromPlan — the club cannot be read', () => {
  it('insert_failed, nothing written: the players are not to blame', async () => {
    adminCupGroupId = 'club-1';
    adminMembersError = { message: 'boom' };
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { ...draftCup, group_id: 'club-1' }, error: null },
      planResult(),
      teeResult(),
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({ error: 'insert_failed' });
    expect(supabaseMock.__fromCalls.some((c) => c.method === 'insert')).toBe(false);
  });
});

describe('createCupMatchesFromPlan — the players on the list', () => {
  const noGamesWritten = () =>
    expect(supabaseMock.__fromCalls.some((c) => c.method === 'insert')).toBe(false);
  const readyToWrite = () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      planResult(),
      teeResult(),
      { data: [{ id: 'game-1' }, { id: 'game-2' }], error: null },
      { data: null, error: null },
    ]);
    setUser('admin-1');
  };

  it('a player who left the cup: not_members, nothing written, and the page is read again', async () => {
    adminParticipantIds = ['A1', 'A2', 'A3', 'B1', 'B2'];
    readyToWrite();
    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({ error: 'not_members' });
    noGamesWritten();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['personal cup', null, '/admin/cup/cup-1?status=matches_changed'],
    ['club cup', 'club-1', '/klubber/club-1/cup/cup-1?status=matches_changed'],
  ])('another organiser made matches first, %s: nothing written, and on to the cup with the reason', async (_cup, groupId, to) => {
    adminCupGroupId = groupId;
    adminExistingGameRows = Array.from({ length: 4 }, (_, i) => ({ id: `g${i}`, source_game_id: null }));
    readyToWrite();
    const { createCupMatchesFromPlan } = await import('./actions');
    await expect(createCupMatchesFromPlan(baseInput())).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(to);
    noGamesWritten();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('the matches cannot be counted: insert_failed, nothing written', async () => {
    adminGamesCountError = { message: 'boom' };
    readyToWrite();
    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({ error: 'insert_failed' });
    noGamesWritten();
  });

  it('the list cannot be read: insert_failed, nothing written', async () => {
    adminParticipantsError = { message: 'boom' };
    readyToWrite();
    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({ error: 'insert_failed' });
    noGamesWritten();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('createCupMatchesFromPlan — rollback when a later write fails (#675)', () => {
  it('game_players insert fails: deletes ALL the games it wrote, returns insert_failed', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin
      { data: draftCup, error: null }, // tournament gate
      planResult(), // plan lookup
      teeResult(), // tee re-validate
      { data: [{ id: 'game-1' }, { id: 'game-2' }], error: null }, // games
      { data: null, error: { message: 'boom' } }, // game_players
      { data: [{ id: 'game-1' }, { id: 'game-2' }], error: null }, // rollback: games.delete().in(...).select('id')
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'insert_failed',
    });

    // The orphan-prevention: every game row inserted so far is deleted (the
    // game_players rows follow via FK cascade), not left as a half-built cup.
    const deleteCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'delete',
    );
    expect(deleteCall, 'games.delete issued for rollback').toBeDefined();
    const inCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'in',
    );
    expect(inCall!.args).toEqual(['id', ['game-1', 'game-2']]);
  });
});

// #2064: the rollback delete is checked. A delete that errors or removes
// nothing leaves half-built games behind, and "insert_failed" ("try again")
// would stack a second batch next to them.
describe('createCupMatchesFromPlan — rollback that did not happen (#2064)', () => {
  it.each([
    {
      what: 'the delete errors',
      result: { data: null, error: { message: 'boom' } },
    },
    { what: 'the delete removes 0 rows', result: { data: [], error: null } },
  ])('$what: rollback_failed, logged', async ({ result }) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin
      { data: draftCup, error: null }, // tournament gate
      planResult(), // plan lookup
      teeResult(), // tee re-validate
      { data: [{ id: 'game-1' }, { id: 'game-2' }], error: null }, // games
      { data: null, error: { message: 'boom' } }, // game_players FAILS
      result, // rollback: games.delete().in(...).select('id')
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'rollback_failed',
    });
    expect(errorSpy).toHaveBeenCalledWith(
      '[cup] deleteCupGames failed',
      expect.objectContaining({ tournamentId: 'cup-1', gameIds: ['game-1', 'game-2'] }),
    );
    const selectAfterDelete = supabaseMock.__fromCalls.filter(
      (c) => c.table === 'games' && c.method === 'select',
    );
    expect(selectAfterDelete.map((c) => c.args)).toContainEqual(['id']);
    errorSpy.mockRestore();
  });
});

// #1441 (F3b): splittet-cup-dag-bunten — to-pass insert (host FØR avledet),
// segment/reveal/source-kolonner, best_ball-mode_config, og
// team_strokes_override-forwarding for greensome.
describe('createCupMatchesFromPlan — splittet cup-dag to-pass insert (#1441)', () => {
  it('host-pass (greensome+best_ball) fullfører før avledet-pass (2 singles); source_game_id mapper til det INNSATTE host-id-et, ikke plan-id-en', async () => {
    // Ekte plan fra F3a-generatoren (#1441, D4) — kryssjekker F3a↔F3b-
    // kontrakten i stedet for en håndbygd fixture. 'handicap'-strategien er
    // deterministisk (ingen rng nødvendig).
    const bundle = generateSplitDayPlan({
      team1: [
        { userId: 'p1', name: 'P1', hcpIndex: 5 },
        { userId: 'p2', name: 'P2', hcpIndex: 10 },
      ],
      team2: [
        { userId: 'p3', name: 'P3', hcpIndex: 6 },
        { userId: 'p4', name: 'P4', hcpIndex: 11 },
      ],
      strategy: 'handicap',
    });
    expect(bundle.map((m) => m.id)).toEqual([
      'greensome_matchplay-1',
      'best_ball-1',
      'singles_matchplay-1',
      'singles_matchplay-2',
    ]);

    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin
      { data: draftCup, error: null }, // tournament gate (fourball 85, greensome unset → default 100)
      planResult(), // plan (best_ball null → best_ball allowance faller til fourball 85)
      teeResult(), // tee re-validate
      { data: [{ id: 'g1' }, { id: 'g2' }], error: null }, // pass 1: the two hosts
      { data: null, error: null }, // their players
      { data: [{ id: 'g3' }, { id: 'g4' }], error: null }, // pass 2: the two derived singles
      { data: null, error: null }, // their players
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    await expect(
      createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches: bundle,
      }),
    ).rejects.toBeInstanceOf(RedirectError);

    const rows = insertedRows('games');
    expect(rows).toHaveLength(4);

    // Pass-rekkefølge: begge host-ene (uten sourceId) FØR begge avledede.
    const [greensomeRow, bestBallRow, singles1Row, singles2Row] = rows;

    expect(greensomeRow).toMatchObject({ hole_segment: 'front9', hole_from: 1, hole_to: 9 });
    expect(greensomeRow.score_visibility).toBe('reveal');
    expect(greensomeRow.source_game_id).toBeUndefined();
    expect(greensomeRow.mode_config).toEqual({
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 100, // ALLOWANCE_DEFAULTS.greensome — draftCup fixture has no override
      par_strokes: 'difference',
    });

    expect(bestBallRow).toMatchObject({ hole_segment: 'back9', hole_from: 10, hole_to: 18 });
    expect(bestBallRow.score_visibility).toBe('reveal');
    expect(bestBallRow.source_game_id).toBeUndefined();
    // #1539/#1551: best_ball bærer allowancen på games-raden, ikke i
    // mode_config — den anvendes én gang når course_handicap fryses, så
    // kampens tavle og cup-poenget leser samme tall.
    expect(bestBallRow.mode_config).toEqual({
      kind: 'best_ball',
      team_size: 2,
      teams_count: 2,
    });
    expect(bestBallRow.hcp_allowance_pct).toBe(85); // draftCups fourball_allowance_pct (D4/D11 ASSUMPTION)
    // Matchplay-familien beholder sitt hjem i mode_config og står på 100 der.
    expect(greensomeRow.hcp_allowance_pct).toBe(100);

    // #1441 (D3): kjernebeviset — source_game_id peker på id-en host-raden
    // settes inn med, ikke plan-lokale 'best_ball-1'.
    expect(singles1Row).toMatchObject({ hole_segment: 'back9', hole_from: 10, hole_to: 18 });
    expect(singles1Row.score_visibility).toBe('reveal');
    expect(singles1Row.source_game_id).toBe(bestBallRow.id);
    expect(singles1Row.mode_config).toEqual({
      kind: 'singles_matchplay',
      team_size: 1,
      match_strokes: 'difference',
      par_strokes: 'difference',
    });

    expect(singles2Row.source_game_id).toBe(bestBallRow.id);
  });

  it('greensome med teamStrokesOverride: forwardes til mode_config.team_strokes_override', async () => {
    const match: CupBatchMatch = {
      id: 'greensome_matchplay-1',
      format: 'greensome_matchplay',
      label: 'Greensome 1',
      side1: ['p1', 'p2'],
      side2: ['p3', 'p4'],
      segment: 'front9',
      flightIndex: 1,
      teamStrokesOverride: { team1: 5, team2: 0 },
    };
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      planResult(),
      teeResult(),
      { data: [{ id: 'game-greensome' }], error: null },
      { data: null, error: null },
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    await expect(
      createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches: [match],
      }),
    ).rejects.toBeInstanceOf(RedirectError);

    const row = insertedRows('games')[0];
    expect(row.mode_config).toEqual({
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 100,
      team_strokes_override: { team1: 5, team2: 0 },
      // #1628: auto-sporet skrives ved siden av. Teen i denne fiksturen har
      // ingen rating-kolonner → samme fallback som veiviseren (rå HCP-indeks):
      // 60/40 av 5/10 = 7, av 6/11 = 8.
      team_strokes_override_auto: { team1: 7, team2: 8 },
      par_strokes: 'difference',
    });
  });

  // #1628: sporet MÅ være det samme tallet veiviseren pre-fylte feltet med —
  // ellers leser runde-starten «arrangøren har rørt feltet» på en urørt verdi
  // (eller motsatt) og re-deriveringen bommer.
  it('team_strokes_override_auto: regnet på spillehandicapet på planens tee, i paritet med veiviserens forslag', async () => {
    const match: CupBatchMatch = {
      id: 'greensome_matchplay-1',
      format: 'greensome_matchplay',
      label: 'Greensome 1',
      side1: ['p1', 'p2'],
      side2: ['p3', 'p4'],
      segment: 'front9',
      flightIndex: 1,
      // Arrangørens eget tall på side 1; side 2 står på forslaget.
      teamStrokesOverride: { team1: 3, team2: 12 },
    };
    // Slope 132 / CR 71.5 / par 72 gjør spillehandicapet ≠ HCP-indeksen, så
    // testen faktisk beviser at rating-settet brukes:
    //   p1: round(20 * 132/113 + (71.5 - 72)) = round(22.86) = 23
    //   p2: round(10 * 132/113 - 0.5)         = round(11.18) = 11
    //   60/40 → round(0.6*11 + 0.4*23) = round(15.8) = 16
    //   p3: round(4 * 132/113 - 0.5) = round(4.17) = 4
    //   p4: round(30 * 132/113 - 0.5) = round(34.54) = 35
    //   60/40 → round(0.6*4 + 0.4*35) = round(16.4) = 16
    adminUserRows = [
      { id: 'p1', gender: 'mens', hcp_index: 20 },
      { id: 'p2', gender: 'mens', hcp_index: 10 },
      { id: 'p3', gender: 'mens', hcp_index: 4 },
      { id: 'p4', gender: 'mens', hcp_index: 30 },
    ];
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      planResult(),
      {
        data: {
          course_id: 'course-1',
          archived_at: null,
          slope_mens: 132,
          course_rating_mens: 71.5,
          par_total_mens: 72,
        },
        error: null,
      },
      { data: [{ id: 'game-greensome' }], error: null },
      { data: null, error: null },
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    await expect(
      createCupMatchesFromPlan({ tournamentId: 'cup-1', expectedExisting: 0, matches: [match] }),
    ).rejects.toBeInstanceOf(RedirectError);

    const row = insertedRows('games')[0];
    const config = row.mode_config as Record<string, unknown>;
    expect(config.team_strokes_override).toEqual({ team1: 3, team2: 12 });
    expect(config.team_strokes_override_auto).toEqual({ team1: 16, team2: 16 });
  });

  it('ikke-greensome format: intet auto-spor', async () => {
    const match: CupBatchMatch = {
      id: 'best_ball-1',
      format: 'best_ball',
      label: 'Best ball 1',
      side1: ['p1', 'p2'],
      side2: ['p3', 'p4'],
      segment: 'back9',
      flightIndex: 1,
      teamStrokesOverride: { team1: 5, team2: 0 },
    };
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      planResult(),
      teeResult(),
      { data: [{ id: 'game-bestball' }], error: null },
      { data: null, error: null },
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    await expect(
      createCupMatchesFromPlan({ tournamentId: 'cup-1', expectedExisting: 0, matches: [match] }),
    ).rejects.toBeInstanceOf(RedirectError);

    const row = insertedRows('games')[0];
    expect(row.mode_config).toEqual({
      kind: 'best_ball',
      team_size: 2,
      teams_count: 2,
    });
  });

  it('planens best_ball_allowance_pct overstyrer best_ball hcp_allowance_pct i stedet for cupens fourball-default (#1441 F3c → #1472)', async () => {
    const match: CupBatchMatch = {
      id: 'best_ball-1',
      format: 'best_ball',
      label: 'Best ball 1',
      side1: ['p1', 'p2'],
      side2: ['p3', 'p4'],
      segment: 'back9',
      flightIndex: 1,
    };
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null }, // fourball_allowance_pct: 85 — skal IKKE brukes her
      planResult({ best_ball_allowance_pct: 70 }), // planen har egen best-ball-andel
      teeResult(),
      { data: [{ id: 'game-bestball' }], error: null },
      { data: null, error: null },
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    await expect(
      createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches: [match],
      }),
    ).rejects.toBeInstanceOf(RedirectError);

    const row = insertedRows('games')[0];
    // #1539/#1551: verdien lander på games-raden, ikke i mode_config.
    expect(row.mode_config).toEqual({
      kind: 'best_ball',
      team_size: 2,
      teams_count: 2,
    });
    expect(row.hcp_allowance_pct).toBe(70);
  });
});

describe('createCupMatchesFromPlan — ordinære preset-matcher beholder dagens kolonner (#1441 regresjon)', () => {
  it('hole_from, hole_to eksplisitt "full"; score_visibility UTELATES (arver DB-default \'live\')', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      planResult(),
      teeResult(),
      { data: [{ id: 'game-1' }], error: null },
      { data: null, error: null },
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    const match: PlannedMatch = {
      id: 'fourball_matchplay-1',
      format: 'fourball_matchplay',
      label: 'Four-ball 1',
      side1: ['A1', 'A2'],
      side2: ['B1', 'B2'],
    };

    await expect(
      createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches: [match],
      }),
    ).rejects.toBeInstanceOf(RedirectError);

    const row = insertedRows('games')[0];
    expect(row).toMatchObject({ hole_segment: 'full', hole_from: 1, hole_to: 18 });
    expect('score_visibility' in row).toBe(false);
    expect('source_game_id' in row).toBe(false);
  });
});

describe('createCupMatchesFromPlan — team_strokes_override-validering (#1441, D10)', () => {
  it('negativt tall: invalid_team_strokes_override FØR noe insertes', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    const match: CupBatchMatch = {
      id: 'greensome_matchplay-1',
      format: 'greensome_matchplay',
      label: 'Greensome 1',
      side1: ['A1', 'A2'],
      side2: ['B1', 'B2'],
      teamStrokesOverride: { team1: -1, team2: 0 },
    };

    expect(
      await createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches: [match],
      }),
    ).toEqual({ error: 'invalid_team_strokes_override' });
    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'tournaments'),
    ).toBe(false);
  });

  it('kun team1 satt (team2 mangler): invalid_team_strokes_override — «begge eller ingen»', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    const match = {
      id: 'greensome_matchplay-1',
      format: 'greensome_matchplay',
      label: 'Greensome 1',
      side1: ['A1', 'A2'],
      side2: ['B1', 'B2'],
      teamStrokesOverride: { team1: 5 },
    } as unknown as CupBatchMatch;

    expect(
      await createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches: [match],
      }),
    ).toEqual({ error: 'invalid_team_strokes_override' });
  });

  it('ikke-heltall (2.5): invalid_team_strokes_override', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    const match: CupBatchMatch = {
      id: 'greensome_matchplay-1',
      format: 'greensome_matchplay',
      label: 'Greensome 1',
      side1: ['A1', 'A2'],
      side2: ['B1', 'B2'],
      teamStrokesOverride: { team1: 2.5, team2: 0 },
    };

    expect(
      await createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches: [match],
      }),
    ).toEqual({ error: 'invalid_team_strokes_override' });
  });
});

describe('createCupMatchesFromPlan — scheduled_tee_off_at / cup-start (#1441 owner-QA, F3d → #1472)', () => {
  it('planen har tee-off: kolonnen settes på BÅDE host- og avledet-pass, samme flight deler tidspunkt', async () => {
    const bundle = generateSplitDayPlan({
      team1: [
        { userId: 'p1', name: 'P1', hcpIndex: 5 },
        { userId: 'p2', name: 'P2', hcpIndex: 10 },
      ],
      team2: [
        { userId: 'p3', name: 'P3', hcpIndex: 6 },
        { userId: 'p4', name: 'P4', hcpIndex: 11 },
      ],
      strategy: 'handicap',
    });

    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin
      { data: draftCup, error: null }, // tournament gate
      planResult({ scheduled_tee_off_at: '2099-06-01T07:00:00.000Z' }), // planens tee-off
      teeResult(),
      { data: [{ id: 'g1' }, { id: 'g2' }], error: null }, // pass 1: the two hosts
      { data: null, error: null }, // their players
      { data: [{ id: 'g3' }, { id: 'g4' }], error: null }, // pass 2: the two derived singles
      { data: null, error: null }, // their players
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    await expect(
      createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches: bundle,
      }),
    ).rejects.toBeInstanceOf(RedirectError);

    const rows = insertedRows('games');
    expect(rows).toHaveLength(4); // greensome host + best_ball host + 2 derived singles
    // Alle fire matchene sitter i flight 1 — cup-starten selv, INGEN
    // forsinkelse. Selve forskyvnings-matematikken for flight ≥2 er dekket
    // av lib/cup/splitDayLineup.test.ts (`resolveScheduledTeeOffAt`) — dette
    // beviset er ren WIRING: begge insert-pass setter kolonnen.
    for (const row of rows) {
      expect(row.scheduled_tee_off_at).toBe('2099-06-01T07:00:00.000Z');
    }
  });

  it('planen har ingen tee-off: kolonnen er null på alle innsatte matcher (dagens oppførsel)', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      planResult(), // scheduled_tee_off_at null
      teeResult(),
      { data: [{ id: 'game-1' }, { id: 'game-2' }], error: null }, // games
      { data: null, error: null }, // game_players
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    await expect(createCupMatchesFromPlan(baseInput())).rejects.toBeInstanceOf(
      RedirectError,
    );

    const rows = insertedRows('games');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.scheduled_tee_off_at).toBeNull();
    }
  });

  it('planens tee-off er i fortiden: tee_off_in_past, ingen matcher opprettet (tilbake til Oppsett)', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: draftCup, error: null },
      planResult({ scheduled_tee_off_at: '2020-01-01T10:00:00.000Z' }), // stale tee-off
      teeResult(),
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'tee_off_in_past',
    });
    expect(
      supabaseMock.__fromCalls.some(
        (c) => c.table === 'games' && c.method === 'insert',
      ),
    ).toBe(false);
  });
});

describe('createCupMatchesFromPlan — ugyldig sourceId (#1441, D3)', () => {
  it('sourceId matcher ingen host-match i planen: invalid_source_match FØR noe insertes', async () => {
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    const match: PlannedMatch = {
      id: 'singles_matchplay-1',
      format: 'singles_matchplay',
      label: 'Singel 1',
      side1: ['A1'],
      side2: ['B1'],
      sourceId: 'does-not-exist',
    };

    expect(
      await createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches: [match],
      }),
    ).toEqual({ error: 'invalid_source_match' });
    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'tournaments'),
    ).toBe(false);
  });
});

describe('createCupMatchesFromPlan — rollback dekker pass 2 (#1441, D3/#675)', () => {
  it('avledet match sin game_players-insert feiler: ruller tilbake BÅDE host- og avledet-spillet', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin
      { data: draftCup, error: null }, // tournament gate
      planResult(), // plan lookup
      teeResult(), // tee re-validate
      { data: [{ id: 'game-host' }], error: null }, // host insert OK
      { data: null, error: null }, // host game_players OK
      { data: [{ id: 'game-derived' }], error: null }, // derived insert OK
      { data: null, error: { message: 'boom' } }, // derived game_players FAILS
      // rollback: the host's CASCADE takes the derived game, so one row back
      { data: [{ id: 'game-host' }], error: null },
    ]);
    setUser('admin-1');
    const { createCupMatchesFromPlan } = await import('./actions');
    const matches: CupBatchMatch[] = [
      {
        id: 'best_ball-1',
        format: 'best_ball',
        label: 'Best ball 1',
        side1: ['p1'],
        side2: ['p3'],
        segment: 'back9',
        flightIndex: 1,
      },
      {
        id: 'singles_matchplay-1',
        format: 'singles_matchplay',
        label: 'Singel 1',
        side1: ['p1'],
        side2: ['p3'],
        segment: 'back9',
        sourceId: 'best_ball-1',
      },
    ];

    expect(
      await createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches,
      }),
    ).toEqual({ error: 'insert_failed' });

    const inCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'in',
    );
    // Begge — host OG avledet — sendes til rollback-sletting (#675-mønsteret
    // dekker nå pass 2, ikke bare pass 1).
    expect(inCall!.args).toEqual(['id', ['game-host', 'game-derived']]);
  });
});

describe('createCupMatchesFromPlan — personlig-cup-taket teller avledede matcher (#1441, D5)', () => {
  // Bunten er 1 host + 2 avledede per flight, så totalen er 3 × antall flights.
  // Begge tallene utledes fra takene, ALDRI som litteraler: #1883 hevet
  // match-taket 16 → 36, og en hardkodet 18-match-fixture sluttet dermed å
  // overskride noe som helst (testen ble grønn på feil grunnlag).
  const HOST_COUNT = Math.floor(MAX_PERSONAL_CUP_MATCHES / 3) + 1;
  // Flightene deler en spiller-pool på nøyaktig deltaker-taket (fire spillere
  // per flight, gjenbrukt på tvers av flights). Det isolerer det testen faktisk
  // handler om: med fire DISTINKTE spillere per flight ville HOST_COUNT flights
  // sprengt deltaker-taket også, og testen hadde svart `too_many_matches` bare
  // fordi match-taket sjekkes først (actions.ts) — riktig svar av feil grunn.
  const QUADS = Math.floor(MAX_PERSONAL_CUP_PLAYERS / 4);

  it('åpnede uttaks-økter teller mot match-taket (#1884)', async () => {
    adminCupCreatedBy = 'user-1'; // ikke-admin passerer som cupens egen skaper
    // Cupen har ingen kamper ennå, men en åpnet singel-økt som vil lage
    // nøyaktig taket minus én. Planen under legger to til → over taket.
    adminPendingLineupRows = [{ slot_count: MAX_PERSONAL_CUP_MATCHES - 1, revealed_at: null }];
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null },
      { data: draftCup, error: null },
      planResult(),
      teeResult(),
    ]);
    setUser('user-1');

    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'too_many_matches',
    });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it('uttaks-tellingen feiler: generer ikke, ikke tell taket for lavt (#1884)', async () => {
    adminCupCreatedBy = 'user-1';
    adminPendingLineupError = { message: 'lineup count boom' };
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null },
      { data: draftCup, error: null },
      planResult(),
      teeResult(),
    ]);
    setUser('user-1');

    const { createCupMatchesFromPlan } = await import('./actions');
    // Fail-closed: et tak vi ikke kan regne ut, er et tak vi ikke håndhever.
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'insert_failed',
    });
    expect(redirectMock).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('host + avledede matcher over match-taket: too_many_matches, ingen insert', async () => {
    adminCupCreatedBy = 'user-1'; // ikke-admin passerer som cupens egen skaper
    adminParticipantIds = Array.from({ length: QUADS }, (_, i) => [`A${i}1`, `A${i}2`, `B${i}1`, `B${i}2`]).flat();
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // requireAdmin (loadRole)
      { data: draftCup, error: null }, // tournament gate (group_id mangler → frittstående)
      planResult(), // plan lookup
      teeResult(), // tee re-validate
    ]);
    setUser('user-1');
    const { createCupMatchesFromPlan } = await import('./actions');

    const hosts: CupBatchMatch[] = Array.from({ length: HOST_COUNT }, (_, i) => ({
      id: `best_ball-${i + 1}`,
      format: 'best_ball',
      label: `Best ball ${i + 1}`,
      side1: [`A${i % QUADS}1`, `A${i % QUADS}2`],
      side2: [`B${i % QUADS}1`, `B${i % QUADS}2`],
      segment: 'back9',
      flightIndex: i + 1,
    }));
    const derived: CupBatchMatch[] = hosts.flatMap((h, i) => [
      {
        id: `singles_matchplay-${i * 2 + 1}`,
        format: 'singles_matchplay' as const,
        label: `Singel ${i * 2 + 1}`,
        side1: [`A${i % QUADS}1`],
        side2: [`B${i % QUADS}1`],
        sourceId: h.id,
      },
      {
        id: `singles_matchplay-${i * 2 + 2}`,
        format: 'singles_matchplay' as const,
        label: `Singel ${i * 2 + 2}`,
        side1: [`A${i % QUADS}2`],
        side2: [`B${i % QUADS}2`],
        sourceId: h.id,
      },
    ]);
    const matches = [...hosts, ...derived];
    // Host-ene ALENE er under taket — det er de avledede som velter det (D5).
    expect(HOST_COUNT).toBeLessThanOrEqual(MAX_PERSONAL_CUP_MATCHES);
    expect(matches).toHaveLength(HOST_COUNT * 3);
    expect(matches.length).toBeGreaterThan(MAX_PERSONAL_CUP_MATCHES);
    // ...og deltakerne holder seg innenfor spiller-taket, så svaret under kan
    // bare komme fra match-taket.
    expect(
      new Set(matches.flatMap((m) => [...m.side1, ...m.side2])).size,
    ).toBeLessThanOrEqual(MAX_PERSONAL_CUP_PLAYERS);

    expect(
      await createCupMatchesFromPlan({
        tournamentId: 'cup-1',
        expectedExisting: 0,
        matches,
      }),
    ).toEqual({ error: 'too_many_matches' });
    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'insert'),
    ).toBe(false);
  });
});

// #1810: begge tellingene i cap-grenen ignorerte error-kanalen. En feilet
// `games`-lesing undertelte match-taket OG hoppet over deltaker-lesingen helt
// (`if (existingGameIds.length > 0)`), så begge takene slapp batchen gjennom.
// Vakta skal feile LUKKET: ingenting er skrevet, så `insert_failed` er riktig
// svar til veiviseren.
describe('createCupMatchesFromPlan — cap-vakta feiler lukket ved lesefeil (#1810)', () => {
  function capSetup() {
    adminCupCreatedBy = 'user-1'; // ikke-admin passerer som cupens egen skaper
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // requireAdmin (loadRole)
      { data: draftCup, error: null }, // tournament gate (frittstående cup)
      planResult(), // plan lookup
      teeResult(), // tee re-validate
    ]);
    setUser('user-1');
  }

  it('games-lesingen feiler: insert_failed, ingen insert', async () => {
    capSetup();
    adminExistingGamesError = { message: 'boom' };

    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan(baseInput())).toEqual({
      error: 'insert_failed',
    });
    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'insert'),
    ).toBe(false);
  });

  it('game_players-lesingen feiler: insert_failed, ingen insert', async () => {
    capSetup();
    // Deltaker-lesingen kjøres bare når det finnes minst ett eksisterende spill.
    adminExistingGameRows = [{ id: 'game-old', source_game_id: null }];
    adminExistingPlayersError = { message: 'boom' };

    const { createCupMatchesFromPlan } = await import('./actions');
    expect(await createCupMatchesFromPlan({ ...baseInput(), expectedExisting: 1 })).toEqual({
      error: 'insert_failed',
    });
    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'insert'),
    ).toBe(false);
  });
});
