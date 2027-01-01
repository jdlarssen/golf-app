import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSupabaseMock, makeRedirectMock, RedirectError, type QueryResult } from '@/tests/serverActionMocks';
import { generateRounds } from './generateRounds';
import { SIM_SETTING_DEFAULTS, SIM_SETTING_KEYS, simSettingField } from './simSettings';

/**
 * Regression test for #647 Bug 1 + Bug 2: startLeagueRoundFlight could never
 * create a flight in prod. The game_players insert sent `status: 'active'` —
 * a column the table does not have (Bug 1) — and `team_number: 1` without a
 * `flight_number`, violating game_players_team_flight_consistency (Bug 2).
 * Either alone rejects the insert, so no league round could ever be played.
 *
 * The corrected payload: no `status`, `team_number: null` (league is solo), and
 * accepted_at via acceptedAtForActor (the #463 confirmation semantics — only
 * the player who starts the flight is confirmed, co-players stay pending).
 */

const redirectMock = makeRedirectMock();
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}));
vi.mock('@/lib/i18n/revalidateLocalePath', () => ({
  revalidatePath: vi.fn(),
}));
// Flip-to-active succeeds → the action redirects right after the insert we
// want to inspect, so the flow stops cleanly without driving more queries.
vi.mock('@/lib/games/startScheduledGame', () => ({
  startScheduledGame: async () => ({ ok: true }),
}));

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => supabaseMock,
}));
// requireAdminOrClubAdminOfLeague reads the league's group_id via the admin
// client before delegating to the role gate; the #727 test below drives that path.
let adminMock: ReturnType<typeof buildSupabaseMock>;
/** S1 (#3042): the flight's genders, read on the admin client after the round locks. */
const ROSTER = { data: [{ id: 'u1', gender: 'mens' }, { id: 'u2', gender: 'ladies' }] };
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

function setUser(id: string) {
  (supabaseMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: { id, email: `${id}@x.no` } },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('startLeagueRoundFlight — game_players insert (#647)', () => {
  it('inserts with no status column and team_number null', async () => {
    supabaseMock = buildSupabaseMock([
      // 1. league_rounds.maybeSingle — wide window so the gate always passes
      {
        data: {
          id: 'r1',
          league_id: 'l1',
          label: 'Runde 1',
          course_id: 'c1',
          tee_box_id: 'tb1',
          opens_at: '2000-01-01T00:00:00Z',
          closes_at: '2099-01-01T00:00:00Z',
          original_closes_at: '2099-01-01T00:00:00Z',
        },
      },
      // 2. leagues.maybeSingle
      { data: { id: 'l1', name: 'Test-liga', course_id: 'c1', tee_box_id: 'tb1', status: 'active', format: 'stroke' } },
      // 3. league_players (membership)
      { data: [{ user_id: 'u1' }, { user_id: 'u2' }] },
      // 4. game_players.insert (the payload under test). S1 (#3042): the
      //    tee_gender roster is read on the admin client, not here.
      { error: null },
    ]);
    // #2214: the round's prior flights are read by the admin client (none);
    // #2207: the flight game itself is inserted by the admin client.
    adminMock = buildSupabaseMock([{ data: [] }, ROSTER, { data: { id: 'g1' }, error: null }]);
    setUser('u1');

    const { startLeagueRoundFlight } = await import('./actions');
    await expect(startLeagueRoundFlight('r1', ['u2'])).rejects.toBeInstanceOf(RedirectError);

    const gpInsert = supabaseMock.__fromCalls.find(
      (c) => c.table === 'game_players' && c.method === 'insert',
    );
    expect(gpInsert, 'game_players insert was issued').toBeDefined();
    const rows = gpInsert!.args[0] as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(2);
    // The non-existent `status` column must never be sent again (Bug 1).
    expect(rows.every((r) => !('status' in r))).toBe(true);
    // Solo → team_number null satisfies team_flight_consistency (Bug 2).
    expect(rows.every((r) => r.team_number === null)).toBe(true);
    // #463: actor confirmed now, co-player pending (acceptedAtForActor).
    const actor = rows.find((r) => r.user_id === 'u1')!;
    const coPlayer = rows.find((r) => r.user_id === 'u2')!;
    expect(typeof actor.accepted_at).toBe('string');
    expect(coPlayer.accepted_at).toBeNull();
    // #1053: u2 is the ladies fixture — teeGenderOf compared against 'female'
    // (a value user_gender never had) and silently mapped everyone to 'mens'.
    expect(actor.tee_gender).toBe('mens');
    expect(coPlayer.tee_gender).toBe('ladies');
  });

  it('inserts the flight game with the admin client, created_by the player (#2207)', async () => {
    supabaseMock = buildSupabaseMock([
      {
        data: {
          id: 'r1',
          league_id: 'l1',
          label: 'Runde 1',
          course_id: 'c1',
          tee_box_id: 'tb1',
          opens_at: '2000-01-01T00:00:00Z',
          closes_at: '2099-01-01T00:00:00Z',
          original_closes_at: '2099-01-01T00:00:00Z',
        },
      },
      { data: { id: 'l1', name: 'Test-liga', course_id: 'c1', tee_box_id: 'tb1', status: 'active', format: 'stroke' } },
      { data: [{ user_id: 'u1' }, { user_id: 'u2' }] },
      { error: null },
    ]);
    adminMock = buildSupabaseMock([{ data: [] }, ROSTER, { data: { id: 'g1' }, error: null }]);
    setUser('u1');

    const { startLeagueRoundFlight } = await import('./actions');
    await expect(startLeagueRoundFlight('r1', ['u2'])).rejects.toBeInstanceOf(RedirectError);

    const adminInsert = adminMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'insert',
    );
    expect(adminInsert?.args[0]).toMatchObject({ created_by: 'u1', league_round_id: 'r1' });
    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'insert'),
    ).toBe(false);
  });
});

/**
 * #2214: one counted flight per player per round. The gate checks everyone in
 * the new flight, not just the player who starts it, and a flight that is
 * still being played locks its players too. The read runs on the admin client:
 * the starter cannot see a co-player's flight under the games SELECT policy, so
 * a request-client read would come back empty and let everyone through.
 *
 * Request-client queue: 1. round · 2. league · 3. membership · 4. tee roster ·
 * 5. game_players insert. Admin-client queue: 1. the round's flights for the
 * new flight's players · 2. the games insert.
 */
describe('startLeagueRoundFlight — one counted flight per player (#2214)', () => {
  const requestQueue = () => [
    {
      data: {
        id: 'r1',
        league_id: 'l1',
        label: 'Runde 1',
        course_id: 'c1',
        tee_box_id: 'tb1',
        opens_at: '2000-01-01T00:00:00Z',
        closes_at: '2099-01-01T00:00:00Z',
        original_closes_at: '2099-01-01T00:00:00Z',
      },
    },
    { data: { id: 'l1', name: 'Test-liga', course_id: 'c1', tee_box_id: 'tb1', status: 'active', format: 'stroke' } },
    { data: [{ user_id: 'u1' }, { user_id: 'u2' }] },
    { error: null },
  ];
  // The request client gets its own empty games answer: that is what the
  // starter's client sees of a co-player's flight under RLS. Before #2214 the
  // gate read there, so a locked co-player went straight through to the insert.
  const requestClient = () =>
    buildSupabaseMock(requestQueue(), {}, { byTable: { games: [{ data: [] }] } });
  const flightOf = (status: string, userId: string, withdrawnAt: string | null = null) => ({
    id: `g-${userId}`,
    status,
    game_players: [{ user_id: userId, withdrawn_at: withdrawnAt }],
  });
  const insertedAnything = () =>
    adminMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'insert') ||
    supabaseMock.__fromCalls.some((c) => c.method === 'insert');

  it('refuses a co-player who already delivered the round, before any insert', async () => {
    supabaseMock = requestClient();
    adminMock = buildSupabaseMock([{ data: [flightOf('finished', 'u2')] }, { data: { id: 'g1' } }]);
    setUser('u1');
    const { startLeagueRoundFlight } = await import('./actions');

    expect(await startLeagueRoundFlight('r1', ['u2'])).toEqual({ error: 'co_player_locked' });
    expect(insertedAnything()).toBe(false);
  });

  it('refuses a co-player who is playing the round in another flight', async () => {
    supabaseMock = requestClient();
    adminMock = buildSupabaseMock([{ data: [flightOf('active', 'u2')] }, { data: { id: 'g1' } }]);
    setUser('u1');
    const { startLeagueRoundFlight } = await import('./actions');

    expect(await startLeagueRoundFlight('r1', ['u2'])).toEqual({ error: 'co_player_locked' });
    expect(insertedAnything()).toBe(false);
  });

  it('refuses the starter with flight_in_progress while their own flight is open', async () => {
    supabaseMock = requestClient();
    adminMock = buildSupabaseMock([{ data: [flightOf('scheduled', 'u1')] }, { data: { id: 'g1' } }]);
    setUser('u1');
    const { startLeagueRoundFlight } = await import('./actions');

    expect(await startLeagueRoundFlight('r1', ['u2'])).toEqual({ error: 'flight_in_progress' });
    expect(insertedAnything()).toBe(false);
  });

  it('refuses the starter with already_played once they delivered', async () => {
    supabaseMock = requestClient();
    adminMock = buildSupabaseMock([{ data: [flightOf('finished', 'u1')] }, { data: { id: 'g1' } }]);
    setUser('u1');
    const { startLeagueRoundFlight } = await import('./actions');

    expect(await startLeagueRoundFlight('r1', ['u2'])).toEqual({ error: 'already_played' });
    expect(insertedAnything()).toBe(false);
  });

  it("reads the round's flights for the whole new flight on the admin client", async () => {
    supabaseMock = requestClient();
    adminMock = buildSupabaseMock([{ data: [] }, ROSTER, { data: { id: 'g1' } }]);
    setUser('u1');
    const { startLeagueRoundFlight } = await import('./actions');

    await expect(startLeagueRoundFlight('r1', ['u2'])).rejects.toBeInstanceOf(RedirectError);

    const adminGames = adminMock.__fromCalls.filter((c) => c.table === 'games');
    expect(adminGames.find((c) => c.method === 'eq')?.args).toEqual(['league_round_id', 'r1']);
    expect(
      adminGames.find((c) => c.method === 'in' && c.args[0] === 'game_players.user_id')?.args[1],
    ).toEqual(['u1', 'u2']);
    expect(
      supabaseMock.__fromCalls.some((c) => c.table === 'games' && c.method === 'select'),
      'no games read on the request client',
    ).toBe(false);
  });

  it('a co-player who withdrew from their finished flight may play again', async () => {
    supabaseMock = requestClient();
    adminMock = buildSupabaseMock([
      { data: [flightOf('finished', 'u2', '2026-06-15T19:00:00Z')] },
      ROSTER,
      { data: { id: 'g1' } },
    ]);
    setUser('u1');
    const { startLeagueRoundFlight } = await import('./actions');

    await expect(startLeagueRoundFlight('r1', ['u2'])).rejects.toBeInstanceOf(RedirectError);
  });

  it('a failed read refuses with round_check_failed and inserts nothing', async () => {
    supabaseMock = requestClient();
    adminMock = buildSupabaseMock([
      { data: null, error: { message: 'boom' } },
      { data: { id: 'g1' } },
    ]);
    setUser('u1');
    const { startLeagueRoundFlight } = await import('./actions');

    expect(await startLeagueRoundFlight('r1', ['u2'])).toEqual({ error: 'round_check_failed' });
    expect(insertedAnything()).toBe(false);
  });
});

/**
 * #675: createLeagueDraft inserted leagues, then league_rounds, then
 * league_players in separate non-transactional steps. A failure after the
 * leagues insert left an orphan draft league in /admin/liga that the
 * non-technical owner could not clean up. The fix rolls the leagues row back
 * (FK on delete cascade clears rounds + players), mirroring
 * startLeagueRoundFlight's rollback.
 */
describe('createLeagueDraft — rollback on insert failure (#675)', () => {
  function leagueForm(): FormData {
    const fd = new FormData();
    fd.set('name', 'Test-liga');
    // Far-future season so the #924 season_over guard never trips this
    // rollback fixture as the wall-clock advances (drift-proof, per #928).
    fd.set('season_start', '2099-01-01');
    fd.set('season_end', '2099-12-31');
    fd.set('format', 'stroke');
    fd.set('scoring', 'net');
    fd.set('standings_model', 'total');
    fd.set('missed_round_policy', 'penalty');
    fd.set('penalty_kind', 'worst_plus_one');
    fd.set('course_scope', 'multi_course'); // no course/tee fields needed
    fd.set('frequency', 'monthly'); // a full season → >0 round windows
    return fd;
  }

  it('deletes the committed leagues row when league_rounds insert fails', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin (loadRole)
      { data: { id: 'L1' }, error: null }, // leagues.insert().select('id').single
      { error: { message: 'boom' } }, // league_rounds.insert FAILS
      { data: { status: 'draft', league_rounds: [], league_players: [] } }, // the league as it is now: nothing in it
      { data: [{ id: 'L1' }], error: null }, // rollback: leagues.delete().eq('id', 'L1')
    ]);
    setUser('admin-1');
    const { createLeagueDraft } = await import('./actions');

    expect(await createLeagueDraft(leagueForm())).toEqual({
      error: 'rounds_failed',
    });

    const del = supabaseMock.__fromCalls.find(
      (c) => c.table === 'leagues' && c.method === 'delete',
    );
    expect(del, 'leagues.delete issued for rollback').toBeDefined();
    const eqCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'leagues' && c.method === 'eq',
    );
    expect(eqCall!.args).toEqual(['id', 'L1']);
  });
});

/**
 * #2662: a league without a club gets its shareable join code when it is
 * created, so the organiser can share the link before the start. A club league
 * gets none: its members join through join_club_league. A taken code (23505 on
 * the partial unique index) draws once more.
 */
describe('createLeagueDraft — join code (#2662)', () => {
  function form(groupId: string | null): FormData {
    const fd = new FormData();
    fd.set('name', 'Vinterliga');
    fd.set('season_start', '2099-01-01');
    fd.set('season_end', '2099-12-31');
    fd.set('standings_model', 'total');
    fd.set('course_scope', 'multi_course');
    fd.set('frequency', 'monthly');
    if (groupId) fd.set('group_id', groupId);
    return fd;
  }

  function leagueInserts() {
    return supabaseMock.__fromCalls
      .filter((c) => c.table === 'leagues' && c.method === 'insert')
      .map((c) => c.args[0] as Record<string, unknown>);
  }

  it('a league without a club gets an 8-character code', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin (loadRole)
      { data: { id: 'L1' }, error: null }, // leagues.insert
      { error: null }, // league_rounds.insert
    ]);
    setUser('admin-1');
    const { createLeagueDraft } = await import('./actions');
    await expect(createLeagueDraft(form(null))).rejects.toBeInstanceOf(RedirectError);
    const [insert] = leagueInserts();
    expect(insert.join_code).toMatch(/^[0-9a-z]{8}$/);
  });

  it('a club league gets no code', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdminOrClubAdmin (loadRole)
      { data: { id: 'L2' }, error: null }, // leagues.insert
      { error: null }, // league_rounds.insert
    ]);
    setUser('admin-1');
    const { createLeagueDraft } = await import('./actions');
    await expect(createLeagueDraft(form('club-1'))).rejects.toBeInstanceOf(RedirectError);
    const [insert] = leagueInserts();
    expect(insert.join_code).toBeNull();
  });

  it('a taken code draws once more and the league is created', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin (loadRole)
      { data: null, error: { code: '23505', message: 'duplicate key value' } }, // first insert
      { data: { id: 'L3' }, error: null }, // second insert
      { error: null }, // league_rounds.insert
    ]);
    setUser('admin-1');
    const { createLeagueDraft } = await import('./actions');
    await expect(createLeagueDraft(form(null))).rejects.toBeInstanceOf(RedirectError);
    const inserts = leagueInserts();
    expect(inserts).toHaveLength(2);
    expect(inserts[0].join_code).not.toBe(inserts[1].join_code);
  });
});

/**
 * The form makes the id of the league, so two presses give one league. A try
 * that finds the league from an earlier one writes only what is not there yet.
 */
describe('createLeagueDraft — one press, one league', () => {
  const ID = '5f0c3d1e-8a57-4a53-9d5e-0c1b2a3f4e5d';
  const ID_TAKEN = {
    data: null,
    error: { code: '23505', message: 'duplicate key value violates unique constraint "leagues_pkey"' },
  };
  const ROLE = { data: { is_admin: true }, error: null };
  const MINE = {
    name: 'Vinterliga', season_start: '2099-01-01', season_end: '2099-03-31', format: 'stroke', scoring: 'net',
    standings_model: 'total', missed_round_policy: 'penalty', penalty_kind: 'worst_plus_one',
    penalty_fixed_over_par: null, best_n_count: null, course_scope: 'multi_course', course_id: null, tee_box_id: null,
    group_id: null, is_simulator: false, sim_settings: null, hcp_allowance_pct: 100, hcp_max_strokes: null,
    status: 'draft',
    league_rounds: roundsAsRead('monthly'),
    league_players: [{ user_id: 'u2' }, { user_id: 'admin-1' }],
  };
  const BARE = { ...MINE, league_rounds: [], league_players: [] };
  const BOOM = { error: { message: 'boom' } };
  const TAKEN = { error: { code: '23505', message: 'duplicate key value' } };

  /** The rounds of the form, last one first and with the time zone as the database writes it. */
  function roundsAsRead(frequency: 'monthly' | 'biweekly') {
    return generateRounds('2099-01-01', '2099-03-31', frequency)
      .map((w) => ({ ...w, opens_at: w.opens_at.replace('Z', '+00:00'), closes_at: w.closes_at.replace('Z', '+00:00') }))
      .reverse();
  }

  function form(name = 'Vinterliga'): FormData {
    const fd = new FormData();
    fd.set('id', ID);
    fd.set('name', name);
    fd.set('season_start', '2099-01-01');
    fd.set('season_end', '2099-03-31');
    fd.set('standings_model', 'total');
    fd.set('course_scope', 'multi_course');
    fd.set('frequency', 'monthly');
    fd.set('player_ids', JSON.stringify(['admin-1', 'u2']));
    return fd;
  }

  async function run(queue: QueryResult[], fd = form()) {
    supabaseMock = buildSupabaseMock(queue);
    setUser('admin-1');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { createLeagueDraft } = await import('./actions');
    try {
      return await createLeagueDraft(fd);
    } catch (err) {
      if (err instanceof RedirectError) return redirectMock.mock.calls.at(-1)![0];
      throw err;
    }
  }
  const writes = () =>
    supabaseMock.__fromCalls.filter((c) => ['insert', 'update', 'delete'].includes(c.method)).map((c) => `${c.table}.${c.method}`);

  it('the league gets the id of the form', async () => {
    expect(await run([ROLE, { data: { id: ID } }, { error: null }, { error: null }])).toBe(`/admin/liga/${ID}`);
    const insert = supabaseMock.__fromCalls.find((c) => c.table === 'leagues' && c.method === 'insert');
    expect(insert!.args[0]).toMatchObject({ id: ID, name: 'Vinterliga' });
  });

  it('a second try opens the league from the first and writes nothing more', async () => {
    expect(await run([ROLE, ID_TAKEN, { data: MINE }])).toBe(`/admin/liga/${ID}`);
    // One try: an id in use is not a join code in use.
    expect(writes()).toEqual(['leagues.insert']);
    expect(supabaseMock.__fromCalls).toContainEqual({ table: 'leagues', method: 'eq', args: ['created_by', 'admin-1'] });
  });

  it('a second try writes what the first did not get to', async () => {
    expect(await run([ROLE, ID_TAKEN, { data: BARE }, { error: null }, { error: null }])).toBe(`/admin/liga/${ID}`);
    expect(writes()).toEqual(['leagues.insert', 'league_rounds.insert', 'league_players.insert']);

    expect(await run([ROLE, ID_TAKEN, { data: { ...MINE, league_players: [] } }, { error: null }])).toBe(`/admin/liga/${ID}`);
    expect(writes()).toEqual(['leagues.insert', 'league_players.insert']);
  });

  it('a draft with nothing in it gets the fields as they are now, and the rest', async () => {
    const queue = [ROLE, ID_TAKEN, { data: BARE }, { data: [{ id: ID }] }, { error: null }, { error: null }];
    expect(await run(queue, form('Vårliga'))).toBe(`/admin/liga/${ID}`);
    expect(writes()).toEqual(['leagues.insert', 'leagues.update', 'league_rounds.insert', 'league_players.insert']);
    expect(supabaseMock.__fromCalls.find((c) => c.method === 'update')!.args[0]).toMatchObject({ name: 'Vårliga' });
  });

  it.each([['no row', { data: [] }], ['an error', BOOM]])('a draft whose fields give %s on update gets nothing more', async (_what, updated) => {
    expect(await run([ROLE, ID_TAKEN, { data: BARE }, updated], form('Vårliga'))).toEqual({ error: 'half_created' });
    expect(writes()).toEqual(['leagues.insert', 'leagues.update']);
  });

  it('a second try that fails leaves the league from the first alone', async () => {
    expect(await run([ROLE, ID_TAKEN, { data: BARE }, BOOM])).toEqual({ error: 'half_created' });
    expect(writes()).toEqual(['leagues.insert', 'league_rounds.insert']);
  });

  describe('a try that fails takes its own league away only when nothing else is in it', () => {
    const MADE = { data: { id: ID } };
    const WROTE = { error: null };
    it.each([
      ['rounds fail, nothing is in it', [BOOM, { data: BARE }, { data: [{ id: ID }] }], 'rounds_failed', true],
      ['rounds fail, it has rounds', [BOOM, { data: { ...MINE, league_players: [] } }], 'half_created', false],
      ['rounds fail, it has players', [BOOM, { data: { ...MINE, league_rounds: [] } }], 'half_created', false],
      ['rounds fail, it has started', [BOOM, { data: { ...BARE, status: 'active' } }], 'half_created', false],
      ['rounds fail, it cannot be read', [BOOM, { data: null, ...BOOM }], 'half_created', false],
      ['rounds fail, it is not taken away', [BOOM, { data: BARE }, { data: [] }], 'half_created', true],
      ['players fail, it has only its rounds', [WROTE, BOOM, { data: { ...MINE, league_players: [] } }, { data: [{ id: ID }] }], 'players_failed', true],
      ['players fail, it has players', [WROTE, BOOM, { data: MINE }], 'half_created', false],
      ['players fail, the rounds are from another try', [TAKEN, BOOM], 'half_created', false],
    ])('%s', async (_what, queue, error, deletes) => {
      expect(await run([ROLE, MADE, ...queue])).toEqual({ error });
      expect(writes().includes('leagues.delete')).toBe(deletes);
    });
  });

  describe('two tries at once: after a row the other one wrote, the league is read again', () => {
    const MADE = { data: { id: ID } };
    it.each([
      ['all is there', { data: MINE }, `/admin/liga/${ID}`],
      ['the other form said something else', { data: { ...MINE, name: 'Vårliga' } }, { error: 'already_created' }],
      ['it cannot be read', { data: null, ...BOOM }, { error: 'half_created' }],
    ])('%s', async (_what, read, answer) => {
      expect(await run([ROLE, MADE, TAKEN, TAKEN, read])).toEqual(answer);
      expect(writes()).not.toContain('leagues.delete');
    });
  });

  it.each([
    ['another name', MINE, form('Vårliga'), 'already_created'],
    ['fewer rounds', { ...MINE, league_rounds: roundsAsRead('monthly').slice(1) }, form(), 'already_created'],
    [
      'as many rounds at other times',
      { ...MINE, league_rounds: roundsAsRead('monthly').map((r) => ({ ...r, closes_at: '2099-01-02T00:00:00+00:00' })) },
      form(),
      'already_created',
    ],
    ['other players', { ...MINE, league_players: [{ user_id: 'u3' }] }, form(), 'already_created'],
    ['a league that has started', { ...MINE, status: 'active' }, form(), 'already_created'],
    ['another name, no players yet', { ...MINE, league_players: [] }, form('Vårliga'), 'already_created_half'],
    ['another name, no rounds yet', { ...MINE, league_rounds: [] }, form('Vårliga'), 'already_created_half'],
  ])('%s: says that the league is there, and writes nothing', async (_what, league, fd, error) => {
    expect(await run([ROLE, ID_TAKEN, { data: league }], fd)).toEqual({ error });
    expect(writes()).toEqual(['leagues.insert']);
  });

  it('a club league is not written when its members cannot be read', async () => {
    const fd = form();
    fd.set('group_id', 'club-1');
    expect(await run([ROLE, { data: null, ...BOOM }], fd)).toEqual({ error: 'insert_failed' });
    expect(writes()).toEqual([]);
  });

  it.each([
    ['a league of someone else', { data: null }],
    ['a read that fails', { data: null, error: { message: 'boom' } }],
  ])('%s is a failed write', async (_what, read) => {
    expect(await run([ROLE, ID_TAKEN, read])).toEqual({ error: 'insert_failed' });
    expect(writes()).toEqual(['leagues.insert']);
  });
});

/**
 * #2638 (replaces the #1144 «always net» lock): the organiser picks net (the
 * default) or gross. The action whitelists the two; anything else, the old
 * 'both' included, lands a net league (trap 3 — RLS/TS guards don't see a raw
 * PostgREST insert, so the action is the layer that has to hold).
 */
describe('createLeagueDraft — scoring is net or gross (#2638)', () => {
  function baseForm(scoring: string | null): FormData {
    const fd = new FormData();
    fd.set('name', 'Brutto-liga');
    fd.set('season_start', '2099-01-01');
    fd.set('season_end', '2099-12-31');
    fd.set('format', 'stroke');
    if (scoring !== null) fd.set('scoring', scoring);
    fd.set('standings_model', 'total');
    fd.set('missed_round_policy', 'penalty');
    fd.set('penalty_kind', 'worst_plus_one');
    fd.set('course_scope', 'multi_course');
    fd.set('frequency', 'monthly');
    return fd;
  }

  async function insertedFor(fd: FormData) {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin (loadRole)
      { data: { id: 'L9' }, error: null }, // leagues.insert().select('id').single
      { error: null }, // league_rounds.insert (no player_ids → no league_players)
    ]);
    setUser('admin-1');
    const { createLeagueDraft } = await import('./actions');
    // Success path ends in redirect() → the mock throws instead of returning.
    await expect(createLeagueDraft(fd)).rejects.toBeInstanceOf(RedirectError);
    const insert = supabaseMock.__fromCalls.find((c) => c.table === 'leagues' && c.method === 'insert');
    return insert!.args[0] as Record<string, unknown>;
  }

  it.each([
    ['gross', 'gross'],
    ['net', 'net'],
    ['both', 'net'],
    ['tull', 'net'],
    [null, 'net'],
  ])('scoring=%s → %s', async (posted, stored) => {
    expect((await insertedFor(baseForm(posted))).scoring).toBe(stored);
  });

  it('a simulator league stores the switch and the default settings', async () => {
    const fd = baseForm('net');
    fd.set('is_simulator', 'true');
    for (const key of SIM_SETTING_KEYS) fd.set(simSettingField(key), SIM_SETTING_DEFAULTS[key]);
    fd.set(simSettingField('wind'), 'BREEZY');
    expect(await insertedFor(fd)).toMatchObject({
      is_simulator: true,
      sim_settings: { ...SIM_SETTING_DEFAULTS, wind: 'BREEZY' },
    });
  });

  it('a regular league stores no settings, even when the post carries some', async () => {
    const fd = baseForm('net');
    fd.set(simSettingField('green_stimp'), '10');
    expect(await insertedFor(fd)).toMatchObject({ is_simulator: false, sim_settings: null });
  });

  // #2660: the handicap share and the stroke cap. A field left out of the post
  // gets the league type's default; a cap field sent empty means no cap.
  describe('handicap share and stroke cap (#2660)', () => {
    function simulatorForm(): FormData {
      const fd = baseForm('net');
      fd.set('is_simulator', 'true');
      for (const key of SIM_SETTING_KEYS) fd.set(simSettingField(key), SIM_SETTING_DEFAULTS[key]);
      return fd;
    }
    function withHcp(fd: FormData, pct: string | null, cap: string | null): FormData {
      if (pct !== null) fd.set('hcp_allowance_pct', pct);
      if (cap !== null) fd.set('hcp_max_strokes', cap);
      return fd;
    }
    const stored = (row: Record<string, unknown>) => [row.hcp_allowance_pct, row.hcp_max_strokes];

    it.each<[string, () => FormData, string | null, string | null, [number, number | null]]>([
      ['a regular league without the fields → 100 %, no cap (#2942)', () => baseForm('net'), null, null, [100, null]],
      ['a simulator league without the fields → 75 %, at most 32', simulatorForm, null, null, [75, 32]],
      ['the organiser’s own share and cap', () => baseForm('net'), '90', '28', [90, 28]],
      ['an empty cap field means no cap', simulatorForm, '75', '', [75, null]],
      ['an empty share field falls back to the default', () => baseForm('net'), '', '', [100, null]],
      ['the bounds are allowed', () => baseForm('net'), '1', '54', [1, 54]],
      ['a gross league stores 100 % and no cap, whatever is posted', () => baseForm('gross'), '75', '32', [100, null]],
    ])('%s', async (_label, form, pct, cap, expected) => {
      expect(stored(await insertedFor(withHcp(form(), pct, cap)))).toEqual(expected);
    });

    it.each<[string | null, string | null, string]>([
      ['0', null, 'hcp_allowance_pct'],
      ['101', null, 'hcp_allowance_pct'],
      ['7.5', null, 'hcp_allowance_pct'],
      ['abc', null, 'hcp_allowance_pct'],
      ['95', '0', 'hcp_max_strokes'],
      ['95', '55', 'hcp_max_strokes'],
      ['95', '20.5', 'hcp_max_strokes'],
      ['95', 'x', 'hcp_max_strokes'],
      ['1e1', null, 'hcp_allowance_pct'],
      ['95', '3e1', 'hcp_max_strokes'],
    ])('share %s, cap %s → refused with %s, before any insert', async (pct, cap, error) => {
      supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
      setUser('admin-1');
      const { createLeagueDraft } = await import('./actions');
      expect(await createLeagueDraft(withHcp(baseForm('net'), pct, cap))).toEqual({ error });
      expect(supabaseMock.__fromCalls.some((c) => c.method === 'insert')).toBe(false);
    });
  });
});

/**
 * #727: the cup/liga UPDATE-by-id paths now route their write through
 * expectAffected, so a silent 0-row no-op (id vanished after the pre-flight
 * fetch) surfaces as the action's error code instead of a false success. One
 * representative path locks the throw→error-code + .select() wiring; the helper
 * itself is unit-tested in lib/supabase/affectedRows.test.ts.
 */
describe('updateLeagueRound — 0-row update is a failure (#727)', () => {
  it('returns update_failed when the round update matches no row', async () => {
    // group_id null → requireAdminOrClubAdminOfLeague delegates to requireAdmin.
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole users.single
      { data: [] }, // league_rounds.update(...).eq('id').select('id') → 0 rows
    ]);
    setUser('admin-1');

    const fd = new FormData();
    fd.set('round_id', 'r1');
    fd.set('league_id', 'l1');
    fd.set('label', 'Runde 1'); // non-empty patch so the update is issued

    const { updateLeagueRound } = await import('./actions');
    expect(await updateLeagueRound(fd)).toEqual({ error: 'update_failed' });

    const upd = supabaseMock.__fromCalls.find(
      (c) => c.table === 'league_rounds' && c.method === 'update',
    );
    expect(upd, 'league_rounds update issued').toBeDefined();
    // The retrofit must chain .select() so PostgREST returns the affected rows.
    const sel = supabaseMock.__fromCalls.find(
      (c) => c.table === 'league_rounds' && c.method === 'select',
    );
    expect(sel, 'update chained .select() for row-count assertion').toBeDefined();
  });
});

/**
 * #2638 (the orchestrator's review, finding 11): a started round of a
 * simulator league keeps its course and tee, here and in the database (0215).
 * A regular league, or a round nobody has started, still changes.
 */
describe('updateLeagueRound — course and tee of a started simulator round (#2638)', () => {
  function teeForm(teeBoxId: string): FormData {
    const fd = new FormData();
    fd.set('round_id', 'r1');
    fd.set('league_id', 'l1');
    fd.set('tee_box_id', teeBoxId);
    return fd;
  }
  const roundUpdates = () =>
    supabaseMock.__fromCalls.filter((c) => c.table === 'league_rounds' && c.method === 'update').map((c) => c.args[0]);

  it.each([
    ['a started simulator round refuses a new tee', true, 1, 'tb2', 'round_settings_locked', []],
    ['a started simulator round takes its own tee again', true, 1, 'tb1', '', [{ tee_box_id: 'tb1' }]],
    ['a simulator round nobody has started changes', true, 0, 'tb2', '', [{ tee_box_id: 'tb2' }]],
    ['a started round in a regular league still changes', false, 1, 'tb2', '', [{ tee_box_id: 'tb2' }]],
  ] as Array<[string, boolean, number, string, string, unknown[]]>)(
    '%s',
    async (_label, isSimulator, gameCount, teeBoxId, error, updates) => {
      adminMock = buildSupabaseMock([
        { data: { group_id: null } },
        { data: { is_simulator: isSimulator } },
        { data: { course_id: 'c1', tee_box_id: 'tb1' } },
        { count: gameCount },
      ]);
      supabaseMock = buildSupabaseMock([
        { data: { is_admin: true }, error: null },
        { data: [{ id: 'r1' }] },
      ]);
      setUser('admin-1');
      const { updateLeagueRound } = await import('./actions');
      const result = await updateLeagueRound(teeForm(teeBoxId));
      expect({ result, updates: roundUpdates() }).toEqual({ result: { error }, updates });
    },
  );

  it('a started simulator round refuses a new course too', async () => {
    adminMock = buildSupabaseMock([
      { data: { group_id: null } },
      { data: { is_simulator: true } },
      { data: { course_id: 'c1', tee_box_id: 'tb1' } },
      { count: 1 },
    ]);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const fd = new FormData();
    fd.set('round_id', 'r1');
    fd.set('league_id', 'l1');
    fd.set('course_id', 'c2');
    const { updateLeagueRound } = await import('./actions');
    expect({ result: await updateLeagueRound(fd), updates: roundUpdates() }).toEqual({
      result: { error: 'round_settings_locked' },
      updates: [],
    });
  });

  it('a round that is not in the form’s league is update_failed, and nothing is written', async () => {
    adminMock = buildSupabaseMock([
      { data: { group_id: null } },
      { data: { is_simulator: true } },
      { data: null },
      { count: 1 },
    ]);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const { updateLeagueRound } = await import('./actions');
    const result = await updateLeagueRound(teeForm('tb2'));
    const boundToLeague = adminMock.__fromCalls.some(
      (c) => c.table === 'league_rounds' && c.method === 'eq' && c.args[0] === 'league_id' && c.args[1] === 'l1',
    );
    expect({ result, boundToLeague, updates: roundUpdates() }).toEqual({
      result: { error: 'update_failed' },
      boundToLeague: true,
      updates: [],
    });
  });

  it('the database guard’s refusal gives the same code (a start that came first)', async () => {
    adminMock = buildSupabaseMock([
      { data: { group_id: null } },
      { data: { is_simulator: true } },
      { data: { course_id: 'c1', tee_box_id: 'tb1' } },
      { count: 0 },
    ]);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      {
        data: null,
        error: {
          message:
            'league_rounds.course_id and tee_box_id of a simulator league are locked once a player has started the round',
        },
      },
    ]);
    setUser('admin-1');
    const { updateLeagueRound } = await import('./actions');
    expect(await updateLeagueRound(teeForm('tb2'))).toEqual({ error: 'round_settings_locked' });
  });
});

/**
 * #737 chaos-injection: the league-draft and league-flight rollbacks (#675/#647)
 * each lacked a test for one branch. These cover the remaining mid-sequence
 * failures so every multi-step league creation path proves it leaves no orphan.
 */
describe('createLeagueDraft — rollback on league_players failure (#737)', () => {
  function leagueFormWithPlayers(): FormData {
    const fd = new FormData();
    fd.set('name', 'Test-liga');
    // Far-future season (drift-proof vs. the #924 season_over guard, per #928).
    fd.set('season_start', '2099-01-01');
    fd.set('season_end', '2099-12-31');
    fd.set('format', 'stroke');
    fd.set('scoring', 'net');
    fd.set('standings_model', 'total');
    fd.set('missed_round_policy', 'penalty');
    fd.set('penalty_kind', 'worst_plus_one');
    fd.set('course_scope', 'multi_course');
    fd.set('frequency', 'monthly');
    fd.set('player_ids', JSON.stringify(['p1', 'p2'])); // standalone → no member filter
    return fd;
  }

  it('deletes the committed leagues row when league_players insert fails', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin
      { data: { id: 'L2' }, error: null }, // leagues.insert().select('id').single
      { error: null }, // league_rounds.insert OK
      { error: { message: 'boom' } }, // league_players.insert FAILS
      { data: { status: 'draft', league_rounds: [], league_players: [] } }, // the league as it is now: no players
      { data: [{ id: 'L1' }], error: null }, // rollback: leagues.delete().eq('id','L2')
    ]);
    setUser('admin-1');
    const { createLeagueDraft } = await import('./actions');

    expect(await createLeagueDraft(leagueFormWithPlayers())).toEqual({
      error: 'players_failed',
    });

    const del = supabaseMock.__fromCalls.find(
      (c) => c.table === 'leagues' && c.method === 'delete',
    );
    expect(del, 'leagues.delete issued for rollback').toBeDefined();
    const eqCall = supabaseMock.__fromCalls.find(
      (c) => c.table === 'leagues' && c.method === 'eq',
    );
    expect(eqCall!.args).toEqual(['id', 'L2']);
  });
});

/**
 * #924: past-window guard, the liga symmetry of #902. A liga round is playable
 * in [opens_at, closes_at]; a round whose window has already closed is
 * unplayable (startLeagueRoundFlight → outside_window), almost always a mistyped
 * year. addLeagueRound blocks adding such a round; createLeagueDraft blocks
 * creating a league whose entire season is already over. Both reuse the #902
 * isTeeOffInPast helper (5-min grace). Edit/reopen paths stay unguarded.
 *
 * Literal far-past (2020) / far-future (2099) instants keep these drift-proof.
 */
describe('addLeagueRound — past close window is blocked (#924)', () => {
  function roundForm(opensAt: string, closesAt: string): FormData {
    const fd = new FormData();
    fd.set('league_id', 'l1');
    fd.set('opens_at', opensAt);
    fd.set('closes_at', closesAt);
    return fd;
  }

  it('rejects a round whose close window is already in the past, no insert', async () => {
    // group_id null → requireAdminOrClubAdminOfLeague delegates to requireAdmin.
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole users.single
    ]);
    setUser('admin-1');

    const { addLeagueRound } = await import('./actions');
    // Both bounds in 2020: window order is valid (closes > opens) so the guard,
    // not the 'window' check, is what rejects it.
    expect(
      await addLeagueRound(roundForm('2020-05-01T08:00', '2020-05-01T18:00')),
    ).toEqual({ error: 'round_in_past' });

    const ins = supabaseMock.__fromCalls.find(
      (c) => c.table === 'league_rounds' && c.method === 'insert',
    );
    expect(ins, 'no league_rounds insert for a past round').toBeUndefined();
  });

  it('accepts a future round and proceeds to the insert', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // loadRole
      { data: { course_scope: 'multi_course', course_id: null, tee_box_id: null } }, // leagues.maybeSingle
      { data: { sequence: 2 } }, // last round sequence
      { data: [{ id: 'r9' }], error: null }, // league_rounds.insert().select('id')
    ]);
    setUser('admin-1');

    const { addLeagueRound } = await import('./actions');
    expect(
      await addLeagueRound(roundForm('2099-05-01T08:00', '2099-05-01T18:00')),
    ).toEqual({ error: '' });

    const ins = supabaseMock.__fromCalls.find(
      (c) => c.table === 'league_rounds' && c.method === 'insert',
    );
    expect(ins, 'future round reaches the insert').toBeDefined();
  });
});

/** The form makes the round's id, so the same press again finds the round from the first. */
describe('addLeagueRound — the same form again', () => {
  const ROUND = '22222222-2222-4222-8222-222222222222';
  const TAKEN = { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "league_rounds_pkey"' } };
  // 08:00 and 18:00 in Oslo, as the database gives them back.
  const STORED = { label: 'Mai', opens_at: '2099-05-01T06:00:00+00:00', closes_at: '2099-05-01T16:00:00+00:00' };

  async function add(tail: QueryResult[], over: Record<string, string> = {}) {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { course_scope: 'multi_course', course_id: null, tee_box_id: null } },
      { data: { sequence: 3 } },
      ...tail,
    ]);
    setUser('admin-1');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fd = new FormData();
    const fields = { id: ROUND, league_id: 'l1', label: 'Mai', opens_at: '2099-05-01T08:00', closes_at: '2099-05-01T18:00', ...over };
    for (const [key, value] of Object.entries(fields)) fd.set(key, value);
    const { addLeagueRound } = await import('./actions');
    const result = await addLeagueRound(fd);
    const calls = supabaseMock.__fromCalls.filter((c) => c.table === 'league_rounds');
    return { result, inserts: calls.filter((c) => c.method === 'insert'), eqs: calls.filter((c) => c.method === 'eq').map((c) => c.args) };
  }

  it('the round gets the id from the form', async () => {
    const { result, inserts } = await add([{ data: [{ id: ROUND }], error: null }]);
    expect(result).toEqual({ error: '' });
    expect(inserts[0].args[0]).toMatchObject({ id: ROUND, sequence: 4 });
  });

  it('a second try gives no new round, and answers like the first', async () => {
    const { result, inserts, eqs } = await add([TAKEN, { data: STORED, error: null }]);
    expect(result).toEqual({ error: '' });
    expect(inserts).toHaveLength(1);
    expect(eqs.slice(-2)).toEqual([['id', ROUND], ['league_id', 'l1']]);
  });

  it('without a name, the name the first try gave is fine', async () => {
    const { result } = await add([TAKEN, { data: { ...STORED, label: 'Runde 4' }, error: null }], { label: '' });
    expect(result).toEqual({ error: '' });
  });

  it.each<Record<string, string>>([{ label: 'Juni' }, { opens_at: '2099-05-01T09:00' }, { closes_at: '2099-05-02T18:00' }])(
    'the form was changed between the tries (%j): says that the first one is there',
    async (over) => {
      expect((await add([TAKEN, { data: STORED, error: null }], over)).result).toEqual({ error: 'already_added' });
    },
  );

  it.each([
    ['another league has the id, or the number of the round was taken', [TAKEN, { data: null, error: null }]],
    ['the round cannot be read', [TAKEN, { data: null, error: { message: 'boom' } }]],
  ] as Array<[string, QueryResult[]]>)('%s: a failed try', async (_what, tail) => {
    expect((await add(tail)).result).toEqual({ error: 'insert_failed' });
  });

  it('an id that is not a uuid is left out', async () => {
    const { inserts } = await add([{ data: [{ id: 'ny' }], error: null }], { id: 'x' });
    expect(inserts[0].args[0]).not.toHaveProperty('id');
  });
});

/** A read that fails is not «finnes ikke», and it is not a league without rounds. */
describe('addLeagueRound — a read before the write fails', () => {
  const FAILED = { data: null, error: { message: 'upstream timeout' } };
  const LEAGUE = { data: { course_scope: 'multi_course', course_id: null, tee_box_id: null }, error: null };

  it.each([
    ['the league cannot be read', [FAILED], 'insert_failed'],
    ['the league is not there', [{ data: null, error: null }], 'not_found'],
    ['the last round cannot be read', [LEAGUE, FAILED], 'insert_failed'],
  ] as Array<[string, QueryResult[], string]>)('%s: no round', async (_what, reads, code) => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }, ...reads, { data: [{ id: 'ny' }], error: null }]);
    setUser('admin-1');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fd = new FormData();
    for (const [key, value] of Object.entries({ league_id: 'l1', opens_at: '2099-05-01T08:00', closes_at: '2099-05-01T18:00' })) fd.set(key, value);
    const { addLeagueRound } = await import('./actions');
    expect(await addLeagueRound(fd)).toEqual({ error: code });
    expect(supabaseMock.__fromCalls.filter((c) => c.method === 'insert')).toHaveLength(0);
  });
});

describe('createLeagueDraft — fully-past season is blocked (#924)', () => {
  function seasonForm(start: string, end: string): FormData {
    const fd = new FormData();
    fd.set('name', 'Test-liga');
    fd.set('season_start', start);
    fd.set('season_end', end);
    fd.set('format', 'stroke');
    fd.set('scoring', 'net');
    fd.set('standings_model', 'total');
    fd.set('missed_round_policy', 'penalty');
    fd.set('penalty_kind', 'worst_plus_one');
    fd.set('course_scope', 'multi_course');
    fd.set('frequency', 'monthly');
    return fd;
  }

  it('rejects a season already entirely over, no leagues insert', async () => {
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null }, // requireAdmin
    ]);
    setUser('admin-1');

    const { createLeagueDraft } = await import('./actions');
    // Whole 2020 season is over → last generated window closed long ago.
    expect(await createLeagueDraft(seasonForm('2020-01-01', '2020-12-31'))).toEqual({
      error: 'season_over',
    });

    const ins = supabaseMock.__fromCalls.find(
      (c) => c.table === 'leagues' && c.method === 'insert',
    );
    expect(ins, 'no leagues insert for a fully-past season').toBeUndefined();
    // The accepted (future-season) path is already locked by the #675/#737
    // tests above, which use a 2026 season and reach the leagues insert.
  });
});

describe('startLeagueRoundFlight — rollback on game_players failure (#737)', () => {
  it('deletes the committed games row when the flight game_players insert fails', async () => {
    supabaseMock = buildSupabaseMock([
      // 1. round (wide window so the gate passes)
      {
        data: {
          id: 'r1',
          league_id: 'l1',
          label: 'Runde 1',
          course_id: 'c1',
          tee_box_id: 'tb1',
          opens_at: '2000-01-01T00:00:00Z',
          closes_at: '2099-01-01T00:00:00Z',
          original_closes_at: '2099-01-01T00:00:00Z',
        },
      },
      // 2. league (active)
      { data: { id: 'l1', name: 'Test-liga', course_id: 'c1', tee_box_id: 'tb1', status: 'active', format: 'stroke' } },
      // 3. membership
      { data: [{ user_id: 'u1' }, { user_id: 'u2' }] },
      // 4. game_players.insert FAILS (the roster is on the admin client, S1)
      { error: { message: 'boom' } },
      // 5. rollback: games.delete().eq('id','g1') — the player's own client,
      //    under "games creator delete" (created_by is the player)
      { error: null },
    ]);
    // #2214: prior flights for the round (none) are read by the admin client;
    // #2207: games.insert(...).select('id').single runs on the admin client.
    adminMock = buildSupabaseMock([{ data: [] }, ROSTER, { data: { id: 'g1' }, error: null }]);
    setUser('u1');
    const { startLeagueRoundFlight } = await import('./actions');

    expect(await startLeagueRoundFlight('r1', ['u2'])).toEqual({
      error: 'insert_failed',
    });

    // The committed flight game is rolled back (game_players cascade), so no
    // orphan game is left for the round.
    const calls = supabaseMock.__fromCalls;
    const delIdx = calls.findIndex(
      (c) => c.table === 'games' && c.method === 'delete',
    );
    expect(delIdx, 'games.delete issued for rollback').toBeGreaterThanOrEqual(0);
    // The `eq` that targets the rollback delete is the first games-eq after it.
    const eqAfter = calls
      .slice(delIdx)
      .find((c) => c.table === 'games' && c.method === 'eq');
    expect(eqAfter!.args).toEqual(['id', 'g1']);
  });
});

/**
 * #2244: removing a league player now goes through a dedicated confirm page,
 * so the action is redirect-based like `removeCupParticipant`. Success lands on
 * the league's own door with a receipt; a refusal or failed delete lands back
 * on the confirm page with `?error=`. The door comes from the league's
 * `group_id` (read by the gate), never from the form.
 *
 * Admin-client sequence: 1. gate group_id · 2. league status · 3. (only on a
 * 0-row delete) does the row still exist?
 * Request-client sequence: 1. loadRole · 2. league_players delete…select.
 */
describe('removeLeaguePlayer — redirect contract (#2244)', () => {
  function removeForm(leagueId = 'l1', userId = 'u2'): FormData {
    const fd = new FormData();
    fd.set('league_id', leagueId);
    fd.set('user_id', userId);
    return fd;
  }

  async function run(fd: FormData): Promise<RedirectError> {
    const { removeLeaguePlayer } = await import('./actions');
    const err = await removeLeaguePlayer(fd).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RedirectError);
    return err as RedirectError;
  }

  function deleteCall() {
    return supabaseMock.__fromCalls.find(
      (c) => c.table === 'league_players' && c.method === 'delete',
    );
  }

  const adminRole = { data: { is_admin: true }, error: null };
  const activeLeague = { data: { status: 'active' }, error: null };
  const deletedOne = { data: [{ user_id: 'u2' }], error: null };

  it('standalone league: deletes the row and lands on /admin/liga with a receipt', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }, activeLeague]);
    supabaseMock = buildSupabaseMock([adminRole, deletedOne]);
    setUser('admin-1');

    const err = await run(removeForm());

    expect(err.url).toBe('/admin/liga/l1?status=player_removed');
    expect(deleteCall(), 'league_players delete issued').toBeDefined();
    const eqArgs = supabaseMock.__fromCalls
      .filter((c) => c.table === 'league_players' && c.method === 'eq')
      .map((c) => c.args);
    expect(eqArgs).toEqual([
      ['league_id', 'l1'],
      ['user_id', 'u2'],
    ]);
  });

  it('club league: lands on the club door, derived from the league (not the form)', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: 'g1' } }, activeLeague]);
    supabaseMock = buildSupabaseMock([adminRole, deletedOne]);
    setUser('admin-1');

    const fd = removeForm();
    // A forged door field must not steer the redirect.
    fd.set('group_id', 'evil');
    fd.set('return_to', 'https://example.com');
    const err = await run(fd);

    expect(err.url).toBe('/klubber/g1/liga/l1?status=player_removed');
  });

  it('finished league: refused server-side, nothing deleted (the table is the season record)', async () => {
    adminMock = buildSupabaseMock([
      { data: { group_id: 'g1' } },
      { data: { status: 'finished' }, error: null },
    ]);
    supabaseMock = buildSupabaseMock([adminRole]);
    setUser('admin-1');

    const err = await run(removeForm());

    expect(err.url).toBe('/klubber/g1/liga/l1/fjern/u2?error=league_finished');
    expect(deleteCall(), 'no delete from a finished league').toBeUndefined();
  });

  it('failed delete: back to the confirm page on the same door with ?error=', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: 'g1' } }, activeLeague]);
    supabaseMock = buildSupabaseMock([
      adminRole,
      { data: null, error: { message: 'boom' } }, // league_players.delete FAILS
    ]);
    setUser('admin-1');

    const err = await run(removeForm());

    expect(err.url).toBe('/klubber/g1/liga/l1/fjern/u2?error=remove_failed');
  });

  // Trap 2: the delete runs on the RLS client, so 0 rows is ambiguous. Ask the
  // admin client: row still there → the delete did not happen; row gone →
  // someone got there first, an honest no-op.
  it.each([
    ['still there → remove_failed', { data: { user_id: 'u2' }, error: null }, '/klubber/g1/liga/l1/fjern/u2?error=remove_failed'],
    ['already gone → honest no-op', { data: null, error: null }, '/klubber/g1/liga/l1?status=player_removed'],
  ])('0-row delete, row %s', async (_label, existence, url) => {
    adminMock = buildSupabaseMock([{ data: { group_id: 'g1' } }, activeLeague, existence], {}, { strictSingle: true });
    supabaseMock = buildSupabaseMock([adminRole, { data: [], error: null }]);
    setUser('admin-1');

    const err = await run(removeForm());

    expect(err.url).toBe(url);
    // The delete chained .select() so PostgREST returns the affected rows.
    const sel = supabaseMock.__fromCalls.find(
      (c) => c.table === 'league_players' && c.method === 'select',
    );
    expect(sel, 'delete chained .select() for the row count').toBeDefined();
  });

  it.each([
    ['league_id', removeForm('', 'u2')],
    ['user_id', removeForm('l1', '')],
  ])('missing %s: redirects away before gating or deleting', async (_field, fd) => {
    adminMock = buildSupabaseMock([]);
    supabaseMock = buildSupabaseMock([]);

    const err = await run(fd);

    expect(err.url).toBe('/');
    expect(adminMock.__fromCalls, 'gate never ran').toHaveLength(0);
    expect(deleteCall(), 'no delete').toBeUndefined();
  });

  it('auth gate: a non-manager of a club league is bounced, nothing deleted', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: 'g1' } }]); // gate
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: false }, error: null }, // loadRole
      { data: { role: 'member' } }, // group_members.maybeSingle → not owner/admin
    ]);
    setUser('member-1');

    const err = await run(removeForm());

    expect(err.url).toBe('/klubber/g1');
    expect(deleteCall(), 'no delete for a non-manager').toBeUndefined();
  });
});

/**
 * #2329: deleting a club league lands on the club page with a named receipt,
 * and a delete that touches no row is a failure, never a «slettet» banner over
 * a league that still stands (bug-prevention #2, same as deleteTournament).
 * Admin-client sequence: 1. gate group_id. Request-client sequence:
 * 1. loadRole · 2. leagues group_id + name · 3. leagues delete…select.
 */
describe('deleteLeague — club receipt and 0-row guard (#2329)', () => {
  const adminRole = { data: { is_admin: true }, error: null };
  const clubLeague = { data: { group_id: 'club-1', name: 'Onsdagsligaen' }, error: null };

  function deleteForm(): FormData {
    const fd = new FormData();
    fd.set('league_id', 'l1');
    return fd;
  }

  it('club league: lands on the club page with status and name', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: 'club-1' } }]);
    supabaseMock = buildSupabaseMock([adminRole, clubLeague, { data: [{ id: 'l1' }], error: null }]);
    setUser('admin-1');

    const { deleteLeague } = await import('./actions');
    const err = await deleteLeague(deleteForm()).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(RedirectError);
    expect((err as RedirectError).url).toBe(
      '/klubber/club-1?status=league_deleted&name=Onsdagsligaen',
    );
  });

  it('a delete that removes no row returns delete_failed and does not redirect', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: 'club-1' } }]);
    supabaseMock = buildSupabaseMock([adminRole, clubLeague, { data: [], error: null }]);
    setUser('admin-1');

    const { deleteLeague } = await import('./actions');
    expect(await deleteLeague(deleteForm())).toEqual({ error: 'delete_failed' });
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

/**
 * #2638: the organiser's round settings. The default can change at any time;
 * a round override keeps only what differs, «Tilbake til standard» stores
 * null, and a started round is locked here and in the database.
 */
describe('updateRoundSimSettings / updateLeagueSimSettings (#2638)', () => {
  const DEFAULT = { ...SIM_SETTING_DEFAULTS };

  /** The per-round form: every select filled in with the default, then `values`. */
  function roundForm(values: Record<string, string>): FormData {
    const fd = new FormData();
    fd.set('league_id', 'L1');
    fd.set('round_id', 'R1');
    for (const key of SIM_SETTING_KEYS) fd.set(simSettingField(key), DEFAULT[key]);
    for (const [k, v] of Object.entries(values)) fd.set(k, v);
    return fd;
  }

  /** Admin reads: the gate's group_id, the league, the round in that league, the round's game count. */
  function adminReads(gameCount: number, isSimulator = true, round: { id: string } | null = { id: 'R1' }) {
    adminMock = buildSupabaseMock([
      { data: { group_id: null } },
      { data: { is_simulator: isSimulator, sim_settings: DEFAULT } },
      { data: round },
      { count: gameCount },
    ]);
  }

  it('a round of another league is not_found: its flights are never counted, nothing is written', async () => {
    adminReads(1, true, null);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const { updateRoundSimSettings } = await import('./actions');
    const result = await updateRoundSimSettings(roundForm({ sim_green_stimp: '12' }));
    expect({
      result,
      counted: adminMock.__fromCalls.some((c) => c.table === 'games'),
      updates: roundUpdates(),
    }).toEqual({ result: { error: 'not_found' }, counted: false, updates: [] });
  });

  const roundUpdates = () =>
    supabaseMock.__fromCalls
      .filter((c) => c.table === 'league_rounds' && c.method === 'update')
      .map((c) => c.args[0]);

  it('keeps only the values that differ from the default', async () => {
    adminReads(0);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: [{ id: 'R1' }] },
    ]);
    setUser('admin-1');
    const { updateRoundSimSettings } = await import('./actions');
    const result = await updateRoundSimSettings(roundForm({ sim_green_stimp: '12', sim_wind: 'CALM' }));
    expect({ result, updates: roundUpdates() }).toEqual({
      result: { error: '' },
      updates: [{ sim_settings: { green_stimp: '12' } }],
    });
  });

  it('«Tilbake til standard» stores null', async () => {
    adminReads(0);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: [{ id: 'R1' }] },
    ]);
    setUser('admin-1');
    const { updateRoundSimSettings } = await import('./actions');
    await updateRoundSimSettings(roundForm({ reset: 'true', sim_green_stimp: '12' }));
    expect(roundUpdates()).toEqual([{ sim_settings: null }]);
  });

  it('a round a player has started is locked, and nothing is written', async () => {
    adminReads(1);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const { updateRoundSimSettings } = await import('./actions');
    const result = await updateRoundSimSettings(roundForm({ sim_green_stimp: '12' }));
    expect({ result, updates: roundUpdates() }).toEqual({
      result: { error: 'round_settings_locked' },
      updates: [],
    });
  });

  it('the database guard’s refusal gives the same code (a start that came first)', async () => {
    adminReads(0);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      {
        data: null,
        error: { code: '42501', message: 'league_rounds.sim_settings is locked once a player has started the round' },
      },
    ]);
    setUser('admin-1');
    const { updateRoundSimSettings } = await import('./actions');
    expect(await updateRoundSimSettings(roundForm({ sim_green_stimp: '12' }))).toEqual({
      error: 'round_settings_locked',
    });
  });

  it('the default of an active league can change; a regular league has none', async () => {
    const leagueForm = () => {
      const fd = new FormData();
      fd.set('league_id', 'L1');
      for (const key of SIM_SETTING_KEYS) fd.set(simSettingField(key), SIM_SETTING_DEFAULTS[key]);
      fd.set(simSettingField('green_stimp'), '11');
      return fd;
    };
    adminMock = buildSupabaseMock([{ data: { group_id: null } }, { data: { is_simulator: true } }]);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: [{ id: 'L1' }] },
    ]);
    setUser('admin-1');
    const { updateLeagueSimSettings } = await import('./actions');
    const ok = await updateLeagueSimSettings(leagueForm());
    const written = supabaseMock.__fromCalls.find((c) => c.table === 'leagues' && c.method === 'update')?.args[0];

    adminMock = buildSupabaseMock([{ data: { group_id: null } }, { data: { is_simulator: false } }]);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const regular = await updateLeagueSimSettings(leagueForm());

    expect({ ok, written, regular }).toEqual({
      ok: { error: '' },
      written: { sim_settings: { ...SIM_SETTING_DEFAULTS, green_stimp: '11' } },
      regular: { error: 'not_simulator' },
    });
  });
});

/**
 * #2638 (the orchestrator's check of 8e8858cad): the fixes from round 2 stay
 * fixed. The round is bound to the form's league in every write, and a read
 * error in the settings actions is update_failed with nothing written, never
 * «not found».
 */
describe('league round actions — bound to the league, read errors are update_failed (#2638)', () => {
  const boundToLeague = (mock: ReturnType<typeof buildSupabaseMock>) =>
    mock.__fromCalls.some(
      (c) => c.table === 'league_rounds' && c.method === 'eq' && c.args[0] === 'league_id' && c.args[1] === 'l1',
    );
  const writes = () =>
    supabaseMock.__fromCalls.filter((c) => (c.table === 'league_rounds' || c.table === 'leagues') && c.method === 'update');

  it('updateLeagueRound updates the round bound to the form’s league', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }, { data: [{ id: 'r1' }] }]);
    setUser('admin-1');
    const fd = new FormData();
    fd.set('round_id', 'r1');
    fd.set('league_id', 'l1');
    fd.set('label', 'Runde 1');
    const { updateLeagueRound } = await import('./actions');
    expect({ result: await updateLeagueRound(fd), bound: boundToLeague(supabaseMock) }).toEqual({
      result: { error: '' },
      bound: true,
    });
  });

  it('overrideRoundWindow updates the round bound to the form’s league', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }, { data: [{ id: 'r1' }] }]);
    setUser('admin-1');
    const fd = new FormData();
    fd.set('round_id', 'r1');
    fd.set('league_id', 'l1');
    fd.set('closes_at', '2026-12-01T20:00');
    const { overrideRoundWindow } = await import('./actions');
    expect({ result: await overrideRoundWindow(fd), bound: boundToLeague(supabaseMock) }).toEqual({
      result: { error: '' },
      bound: true,
    });
  });

  function settingsForm(roundId?: string): FormData {
    const fd = new FormData();
    fd.set('league_id', 'l1');
    if (roundId) fd.set('round_id', roundId);
    for (const key of SIM_SETTING_KEYS) fd.set(simSettingField(key), SIM_SETTING_DEFAULTS[key]);
    return fd;
  }
  const boom = { error: { message: 'boom' } };

  it.each([
    ['updateLeagueSimSettings: the league read fails', 'league', [{ data: { group_id: null } }, boom]],
    [
      'updateRoundSimSettings: the league read fails',
      'round',
      [{ data: { group_id: null } }, boom, { data: { id: 'r1' } }],
    ],
    [
      'updateRoundSimSettings: the round read fails',
      'round',
      [{ data: { group_id: null } }, { data: { is_simulator: true, sim_settings: SIM_SETTING_DEFAULTS } }, boom],
    ],
  ] as Array<[string, 'league' | 'round', QueryResult[]]>)('%s → update_failed, nothing written', async (_label, which, admin) => {
    adminMock = buildSupabaseMock(admin);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }]);
    setUser('admin-1');
    const { updateLeagueSimSettings, updateRoundSimSettings } = await import('./actions');
    const result =
      which === 'league' ? await updateLeagueSimSettings(settingsForm()) : await updateRoundSimSettings(settingsForm('r1'));
    expect({ result, writes: writes().length }).toEqual({ result: { error: 'update_failed' }, writes: 0 });
  });
});

/**
 * Audit 2026-11-20: a league starts only from draft and finishes only from
 * active. The status write carries the expected status, so a replayed or
 * double-tapped post cannot reopen a finished league or start it twice.
 */
describe('startLeague / finishLeague — the status write carries the expected status', () => {
  const adminRole = { data: { is_admin: true }, error: null };
  const form = () => {
    const fd = new FormData();
    fd.set('league_id', 'l1');
    return fd;
  };
  const statusEq = () =>
    supabaseMock.__fromCalls
      .filter((c) => c.table === 'leagues' && c.method === 'eq' && c.args[0] === 'status')
      .map((c) => c.args[1]);

  it('startLeague only flips a draft league', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([adminRole, { count: 1 }, { count: 2 }, { data: [{ id: 'l1' }] }]);
    setUser('admin-1');
    const { startLeague } = await import('./actions');
    expect({ result: await startLeague(form()), statusEq: statusEq() }).toEqual({
      result: { error: '' },
      statusEq: ['draft'],
    });
  });

  it('startLeague on a finished league: wrong_status', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }, { data: { status: 'finished' }, error: null }]);
    supabaseMock = buildSupabaseMock([adminRole, { count: 1 }, { count: 2 }, { data: [] }]);
    setUser('admin-1');
    const { startLeague } = await import('./actions');
    expect(await startLeague(form())).toEqual({ error: 'wrong_status' });
  });

  it('startLeague twice: the second tap finds the league active and is a no-op success', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }, { data: { status: 'active' }, error: null }]);
    supabaseMock = buildSupabaseMock([adminRole, { count: 1 }, { count: 2 }, { data: [] }]);
    setUser('admin-1');
    const { startLeague } = await import('./actions');
    expect(await startLeague(form())).toEqual({ error: '' });
  });

  it('finishLeague only flips an active league', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([adminRole, { data: [{ id: 'l1' }] }]);
    setUser('admin-1');
    const { finishLeague } = await import('./actions');
    expect({ result: await finishLeague(form()), statusEq: statusEq() }).toEqual({
      result: { error: '' },
      statusEq: ['active'],
    });
  });

  it('finishLeague on a draft league: wrong_status', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }, { data: { status: 'draft' }, error: null }]);
    supabaseMock = buildSupabaseMock([adminRole, { data: [] }]);
    setUser('admin-1');
    const { finishLeague } = await import('./actions');
    expect(await finishLeague(form())).toEqual({ error: 'wrong_status' });
  });

  it('finishLeague twice: the second tap finds it finished and is a no-op success', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }, { data: { status: 'finished' }, error: null }]);
    supabaseMock = buildSupabaseMock([adminRole, { data: [] }]);
    setUser('admin-1');
    const { finishLeague } = await import('./actions');
    expect(await finishLeague(form())).toEqual({ error: '' });
  });
});

describe('addLeaguePlayers — a finished league takes no new players (audit 2026-11-20)', () => {
  it('refuses with league_finished and writes nothing', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { group_id: null, status: 'finished' }, error: null },
    ]);
    setUser('admin-1');
    const fd = new FormData();
    fd.set('league_id', 'l1');
    fd.set('player_ids', JSON.stringify(['u1']));
    const { addLeaguePlayers } = await import('./actions');
    const result = await addLeaguePlayers(fd);
    const upserts = supabaseMock.__fromCalls.filter((c) => c.table === 'league_players' && c.method === 'upsert');
    expect({ result, upserts: upserts.length }).toEqual({ result: { error: 'league_finished' }, upserts: 0 });
  });

  it('an active league still takes players', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { group_id: null, status: 'active' }, error: null },
      { data: null, error: null }, // upsert
    ]);
    setUser('admin-1');
    const fd = new FormData();
    fd.set('league_id', 'l1');
    fd.set('player_ids', JSON.stringify(['u1']));
    const { addLeaguePlayers } = await import('./actions');
    expect(await addLeaguePlayers(fd)).toEqual({ error: '' });
  });
});

describe('addLeaguePlayers — a club league takes only the members of the club (#3199)', () => {
  const add = async (members: { data: unknown; error: unknown }) => {
    adminMock = buildSupabaseMock([{ data: { group_id: 'g1' } }]);
    supabaseMock = buildSupabaseMock([
      { data: { is_admin: true }, error: null },
      { data: { group_id: 'g1', status: 'active' }, error: null },
      members as never,
      { data: null, error: null }, // upsert
    ]);
    setUser('admin-1');
    const fd = new FormData();
    fd.set('league_id', 'l1');
    fd.set('player_ids', JSON.stringify(['u1', 'u2']));
    const { addLeaguePlayers } = await import('./actions');
    const result = await addLeaguePlayers(fd);
    const upserts = supabaseMock.__fromCalls.filter((c) => c.table === 'league_players' && c.method === 'upsert');
    return { result, added: upserts.flatMap((c) => (c.args[0] as { user_id: string }[]).map((r) => r.user_id)) };
  };

  it('the members cannot be read → players_failed, nobody is added', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await add({ data: null, error: { message: 'nede' } })).toEqual({
      result: { error: 'players_failed' },
      added: [],
    });
  });

  it('a player who is not in the club is left out', async () => {
    expect(await add({ data: [{ user_id: 'u2' }], error: null })).toEqual({ result: { error: '' }, added: ['u2'] });
  });
});

describe('round window edits — a close before the open is «window» (audit 2026-11-20)', () => {
  // The CHECK (closes_at > opens_at, 0080) refuses the row; the organiser gets
  // the same message as when adding a round, not «could not save».
  const checkViolation = {
    data: null,
    error: {
      code: '23514',
      message: 'new row for relation "league_rounds" violates check constraint "league_rounds_check"',
    },
  };

  it('updateLeagueRound', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }, checkViolation]);
    setUser('admin-1');
    const fd = new FormData();
    fd.set('round_id', 'r1');
    fd.set('league_id', 'l1');
    fd.set('closes_at', '2026-12-01T20:00');
    const { updateLeagueRound } = await import('./actions');
    expect(await updateLeagueRound(fd)).toEqual({ error: 'window' });
  });

  it('overrideRoundWindow', async () => {
    adminMock = buildSupabaseMock([{ data: { group_id: null } }]);
    supabaseMock = buildSupabaseMock([{ data: { is_admin: true }, error: null }, checkViolation]);
    setUser('admin-1');
    const fd = new FormData();
    fd.set('round_id', 'r1');
    fd.set('league_id', 'l1');
    fd.set('closes_at', '2026-12-01T20:00');
    const { overrideRoundWindow } = await import('./actions');
    expect(await overrideRoundWindow(fd)).toEqual({ error: 'window' });
  });
});
