import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * Regression test for #647 Bug 3: getLigaSnapshot crashed the whole
 * `/liga/[id]` season table with a 500 (Postgres 42703 `column
 * course_holes.par does not exist`) as soon as one round had a finished
 * flight, because the course_holes select still referenced the `par` column
 * dropped in migration 0040 (replaced by par_mens/par_ladies/par_juniors).
 *
 * The runtime crash only reproduces against real Postgres (live proof = K5),
 * so this test locks the column-name contract: it drives a minimal league
 * with one finished flight through the loader and asserts the course_holes
 * select requests the per-gender columns and never a standalone `par`.
 */

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => supabaseMock,
}));

describe('getLigaSnapshot — course_holes par-select (#647)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('selects per-gender par columns, never the dropped `par`', async () => {
    supabaseMock = buildSupabaseMock([
      // 1. leagues.maybeSingle
      {
        data: {
          id: 'l1',
          name: 'Test-liga',
          season_start: '2026-06-01',
          season_end: '2026-09-01',
          format: 'stroke',
          scoring: 'net',
          standings_model: 'total',
          missed_round_policy: 'must_play_all',
          penalty_kind: 'worst_plus_one',
          penalty_fixed_over_par: null,
          best_n_count: null,
          course_scope: 'single_course',
          course_id: 'c1',
          tee_box_id: 'tb1',
          status: 'active',
          created_by: 'admin',
          created_at: '2026-06-01T00:00:00Z',
          started_at: '2026-06-01T00:00:00Z',
          finished_at: null,
          group_id: null,
        },
      },
      // 2. Promise.all → league_rounds, league_players (array order)
      {
        data: [
          {
            id: 'r1',
            sequence: 1,
            label: 'Runde 1',
            course_id: 'c1',
            tee_box_id: 'tb1',
            opens_at: '2026-06-15T04:00:00Z',
            closes_at: '2026-06-15T20:00:00Z',
            original_closes_at: '2026-06-15T20:00:00Z',
            window_overridden_at: null,
          },
        ],
      },
      { data: [] }, // league_players
      // 3. games (roundIds.length > 0 → runs; course_id triggers course_holes fetch)
      {
        data: [
          {
            id: 'g1',
            status: 'finished',
            course_id: 'c1',
            tee_box_id: 'tb1',
            league_round_id: 'r1',
            delivered_outside_window: false,
          },
        ],
      },
      // 4. Promise.all → game_players, scores (both paged: they claim their entries first, in array order — #1894, #2227), course_holes, tee_boxes
      { data: [] }, // game_players
      { data: [] }, // scores
      {
        data: [
          { course_id: 'c1', hole_number: 1, par_mens: 4, par_ladies: 5, par_juniors: 4, stroke_index: 1 },
        ],
      },
      { data: [{ id: 'tb1', par_total_mens: 72, par_total_ladies: 74, par_total_juniors: 72 }] },
    ]);

    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');
    expect(snap).not.toBeNull();

    const holesSelect = supabaseMock.__fromCalls.find(
      (c) => c.table === 'course_holes' && c.method === 'select',
    );
    expect(holesSelect, 'course_holes select was issued').toBeDefined();
    const cols = holesSelect!.args[0] as string;
    expect(cols).toContain('par_mens');
    expect(cols).toContain('par_ladies');
    expect(cols).toContain('par_juniors');
    // No standalone `par` token — that would re-introduce the 42703 crash.
    expect(cols).not.toMatch(/(^|[\s,])par($|[\s,])/);
  });
});

describe('getLigaSnapshot — stableford per-gender par (#677)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('scores a ladies player against ladies par, not mens par', async () => {
    // Two-player stableford flight, both CH 0 (net = gross, no stroke allocation).
    // Hole 1: par_mens 4 / par_ladies 5. Hole 2: par_mens 4 / par_ladies 4.
    // Both score gross {5, 4}. Standard stableford points = max(0, 2 + par − net):
    //   Ladies F:  h1 par5 net5 → 2 pts; h2 par4 net4 → 2 pts; total 4.
    //   Mens  M:   h1 par4 net5 → 1 pt;  h2 par4 net4 → 2 pts; total 3.
    // With the men's-par bug, F would also score h1 as par4 net5 → 1 pt → total 3.
    // So a correct snapshot ranks F (4) above M (3); the bug ties them at 3.
    supabaseMock = buildSupabaseMock([
      // 1. leagues.maybeSingle
      {
        data: {
          id: 'l1',
          name: 'Stableford-liga',
          season_start: '2026-06-01',
          season_end: '2026-09-01',
          format: 'stableford',
          scoring: 'net',
          standings_model: 'total',
          missed_round_policy: 'penalty',
          penalty_kind: 'worst_plus_one',
          penalty_fixed_over_par: null,
          best_n_count: null,
          course_scope: 'single_course',
          course_id: 'c1',
          tee_box_id: 'tb1',
          status: 'active',
          created_by: 'admin',
          created_at: '2026-06-01T00:00:00Z',
          started_at: '2026-06-01T00:00:00Z',
          finished_at: null,
          group_id: null,
        },
      },
      // 2. Promise.all → league_rounds, league_players
      {
        data: [
          {
            id: 'r1',
            sequence: 1,
            label: 'Runde 1',
            course_id: 'c1',
            tee_box_id: 'tb1',
            opens_at: '2026-06-15T04:00:00Z',
            closes_at: '2026-06-15T20:00:00Z',
            original_closes_at: '2026-06-15T20:00:00Z',
            window_overridden_at: null,
          },
        ],
      },
      {
        data: [
          { user_id: 'F', accepted_at: '2026-06-01T00:00:00Z', users: { name: 'Frida', nickname: null } },
          { user_id: 'M', accepted_at: '2026-06-01T00:00:00Z', users: { name: 'Magnus', nickname: null } },
        ],
      },
      // 3. games
      {
        data: [
          {
            id: 'g1',
            status: 'finished',
            course_id: 'c1',
            tee_box_id: 'tb1',
            league_round_id: 'r1',
            delivered_outside_window: false,
          },
        ],
      },
      // 4. Promise.all → game_players, scores (both paged: they claim their entries first, in array order — #1894, #2227), course_holes, tee_boxes
      {
        data: [
          { game_id: 'g1', user_id: 'F', course_handicap: 0, tee_gender: 'ladies', submitted_at: '2026-06-15T18:00:00Z', withdrawn_at: null },
          { game_id: 'g1', user_id: 'M', course_handicap: 0, tee_gender: 'mens', submitted_at: '2026-06-15T18:00:00Z', withdrawn_at: null },
        ],
      },
      {
        data: [
          { game_id: 'g1', user_id: 'F', hole_number: 1, strokes: 5 },
          { game_id: 'g1', user_id: 'F', hole_number: 2, strokes: 4 },
          { game_id: 'g1', user_id: 'M', hole_number: 1, strokes: 5 },
          { game_id: 'g1', user_id: 'M', hole_number: 2, strokes: 4 },
        ],
      },
      {
        data: [
          { course_id: 'c1', hole_number: 1, par_mens: 4, par_ladies: 5, par_juniors: 4, stroke_index: 1 },
          { course_id: 'c1', hole_number: 2, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 2 },
        ],
      },
      { data: [{ id: 'tb1', par_total_mens: 72, par_total_ladies: 74, par_total_juniors: 72 }] },
    ]);

    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');
    expect(snap).not.toBeNull();

    const net = snap!.standings.net!;
    const fRow = net.rows.find((r) => r.userId === 'F')!;
    const mRow = net.rows.find((r) => r.userId === 'M')!;
    // Ladies par on hole 1 earns F a point M doesn't get.
    expect(fRow.value).toBe(4);
    expect(mRow.value).toBe(3);
    expect(net.rows[0].userId).toBe('F'); // F ranks first on her correct ladies par
  });
});

describe('getLigaSnapshot: the cards that do not count (notCountingUserIds)', () => {
  const at = '2026-06-15T18:00:00Z';
  const LEAGUE_ROW = {
    id: 'l1', name: 'Stableford-liga', season_start: '2026-06-01', season_end: '2026-09-01',
    format: 'stableford', scoring: 'net', standings_model: 'total', missed_round_policy: 'penalty',
    penalty_kind: 'worst_plus_one', penalty_fixed_over_par: null, best_n_count: null,
    course_scope: 'single_course', course_id: 'c1', tee_box_id: 'tb1', status: 'active',
    created_by: 'admin', created_at: '2026-06-01T00:00:00Z', started_at: '2026-06-01T00:00:00Z',
    finished_at: null, group_id: null,
  };
  const ROUND_ROWS = [{
    id: 'r1', sequence: 1, label: 'Runde 1', course_id: 'c1', tee_box_id: 'tb1',
    opens_at: '2026-06-15T04:00:00Z', closes_at: '2026-06-15T20:00:00Z',
    original_closes_at: '2026-06-15T20:00:00Z', window_overridden_at: null,
  }];
  const PLAYER_ROWS = ['F', 'M', 'E'].map((user_id) => ({
    user_id, accepted_at: '2026-06-01T00:00:00Z', users: { name: user_id, nickname: null },
  }));
  const GAME_ROWS = [{
    id: 'g1', status: 'finished', course_id: 'c1', tee_box_id: 'tb1', league_round_id: 'r1',
    delivered_outside_window: false,
  }];
  const flight = (submitted: Record<string, string | null>) => [
    { data: LEAGUE_ROW },
    { data: ROUND_ROWS },
    { data: PLAYER_ROWS },
    { data: GAME_ROWS },
    {
      data: Object.entries(submitted).map(([user_id, submitted_at]) => ({
        game_id: 'g1',
        user_id,
        course_handicap: 0,
        tee_gender: 'mens',
        submitted_at,
        approved_at: null,
        withdrawn_at: null,
      })),
    },
    {
      data: Object.keys(submitted).flatMap((user_id) =>
        [1, 2].map((hole_number) => ({ game_id: 'g1', user_id, hole_number, strokes: 4 })),
      ),
    },
    {
      data: [1, 2].map((hole_number) => ({
        course_id: 'c1', hole_number, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: hole_number,
      })),
    },
    { data: [{ id: 'tb1', par_total_mens: 72, par_total_ladies: 72, par_total_juniors: 72 }] },
  ];

  it.each([
    ['one delivered card: neither counts', { F: at, M: null }, ['F', 'M']],
    ['two delivered cards: only the third is out', { F: at, M: at, E: null }, ['E']],
  ])('%s', async (_name, submitted, expected) => {
    supabaseMock = buildSupabaseMock(flight(submitted));
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const round = (await getLigaSnapshot('l1'))!.rounds[0];
    expect([...round.notCountingUserIds].sort()).toEqual(expected);
    // The start gate reads this one, so it stays as it was.
    expect([...round.deliveredUserIds].sort()).toEqual(Object.keys(submitted).sort());
  });
});

describe('getLigaSnapshot — per-round deliveredUserIds (#740)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  /**
   * Baseline fixture: one league, one round, one game.
   * game_players injected per-test to assert the three gate cases.
   */
  function buildQueue(
    gamePlayers: Array<{
      game_id: string;
      user_id: string;
      course_handicap: number | null;
      tee_gender: string;
      submitted_at: string | null;
      withdrawn_at: string | null;
    }>,
    gameStatus: string = 'finished',
    leaguePlayers: Array<{ user_id: string; accepted_at: string | null; users: null }> = [],
  ) {
    return buildSupabaseMock([
      // 1. leagues.maybeSingle
      {
        data: {
          id: 'l1',
          name: 'Test-liga',
          season_start: '2026-06-01',
          season_end: '2026-09-01',
          format: 'stroke',
          scoring: 'net',
          standings_model: 'total',
          missed_round_policy: 'must_play_all',
          penalty_kind: 'worst_plus_one',
          penalty_fixed_over_par: null,
          best_n_count: null,
          course_scope: 'single_course',
          course_id: null,
          tee_box_id: null,
          status: 'active',
          created_by: 'admin',
          created_at: '2026-06-01T00:00:00Z',
          started_at: '2026-06-01T00:00:00Z',
          finished_at: null,
          group_id: null,
          join_code: 'abcd2345',
        },
      },
      // 2. Promise.all → league_rounds, league_players
      {
        data: [
          {
            id: 'r1',
            sequence: 1,
            label: 'Runde 1',
            course_id: null,
            tee_box_id: null,
            opens_at: '2026-06-15T04:00:00Z',
            closes_at: '2026-06-15T20:00:00Z',
            original_closes_at: '2026-06-15T20:00:00Z',
            window_overridden_at: null,
          },
        ],
      },
      { data: leaguePlayers }, // league_players
      // 3. games
      {
        data: [
          {
            id: 'g1',
            status: gameStatus,
            course_id: null,
            tee_box_id: null,
            league_round_id: 'r1',
            delivered_outside_window: false,
          },
        ],
      },
      // 4. Promise.all → game_players, scores (both paged: they claim their entries first, in array order — #1894, #2227), course_holes, tee_boxes
      { data: gamePlayers },
      { data: [] }, // scores
      // course_holes and tee_boxes fetches are skipped when courseIds/teeBoxIds empty
    ]);
  }

  it('includes user with finished + non-withdrawn flight', async () => {
    supabaseMock = buildQueue([
      { game_id: 'g1', user_id: 'U1', course_handicap: 18, tee_gender: 'mens', submitted_at: '2026-06-15T18:00:00Z', withdrawn_at: null },
    ]);
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');
    expect(snap).not.toBeNull();
    expect(snap!.rounds[0].deliveredUserIds).toContain('U1');
  });

  it('excludes user who has withdrawn (withdrawn_at !== null)', async () => {
    supabaseMock = buildQueue([
      { game_id: 'g1', user_id: 'U2', course_handicap: 18, tee_gender: 'mens', submitted_at: '2026-06-15T18:00:00Z', withdrawn_at: '2026-06-15T19:00:00Z' },
    ]);
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');
    expect(snap).not.toBeNull();
    expect(snap!.rounds[0].deliveredUserIds).not.toContain('U2');
  });

  it('excludes user with started-but-not-finished flight (status !== finished)', async () => {
    supabaseMock = buildQueue(
      [
        { game_id: 'g1', user_id: 'U3', course_handicap: 18, tee_gender: 'mens', submitted_at: null, withdrawn_at: null },
      ],
      'active', // game status is active, not finished
    );
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');
    expect(snap).not.toBeNull();
    expect(snap!.rounds[0].deliveredUserIds).not.toContain('U3');
  });

  it('#2662: hasPlayed follows a delivered card (the intro card shows until then), join_code is carried', async () => {
    supabaseMock = buildQueue(
      [
        { game_id: 'g1', user_id: 'U1', course_handicap: 18, tee_gender: 'mens', submitted_at: '2026-06-15T18:00:00Z', withdrawn_at: null },
      ],
      'finished',
      [
        { user_id: 'U1', accepted_at: '2026-06-01T00:00:00Z', users: null },
        // Joined through the link, has not played yet.
        { user_id: 'U9', accepted_at: '2026-06-20T00:00:00Z', users: null },
      ],
    );
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');
    expect({
      joinCode: snap!.league.join_code,
      played: snap!.participants.map((p) => [p.userId, p.hasPlayed]),
    }).toEqual({ joinCode: 'abcd2345', played: [['U1', true], ['U9', false]] });
  });

  it('#2214: lists a player in an active flight under inProgressUserIds, not a withdrawn one', async () => {
    supabaseMock = buildQueue(
      [
        { game_id: 'g1', user_id: 'U4', course_handicap: 18, tee_gender: 'mens', submitted_at: null, withdrawn_at: null },
        { game_id: 'g1', user_id: 'U5', course_handicap: 18, tee_gender: 'mens', submitted_at: null, withdrawn_at: '2026-06-15T19:00:00Z' },
      ],
      'active',
    );
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');
    expect({
      inProgress: snap!.rounds[0].inProgressUserIds,
      delivered: snap!.rounds[0].deliveredUserIds,
    }).toEqual({ inProgress: ['U4'], delivered: [] });
  });
});

describe('getLigaSnapshot — game_players over 1 000 rader (#2227)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('tar med en spiller som bare står på side 2 av game_players', async () => {
    // PostgREST kutter ved 1 000 rader uten å si fra. En full første side og en
    // side på 40 er 40 medlemmer × 26 runder; spilleren på side 2 må med.
    const row = (userId: string) => ({
      game_id: 'g1',
      user_id: userId,
      course_handicap: 18,
      tee_gender: 'mens',
      submitted_at: '2026-06-15T18:00:00Z',
      withdrawn_at: null,
    });
    const page1 = Array.from({ length: 1000 }, (_, i) => row(`P${i}`));
    const page2 = [...Array.from({ length: 39 }, (_, i) => row(`Q${i}`)), row('SIDE2')];

    supabaseMock = buildSupabaseMock(
      [
        // 1. leagues.maybeSingle
        {
          data: {
            id: 'l1',
            name: 'Klubbliga',
            season_start: '2026-04-01',
            season_end: '2026-10-01',
            format: 'stroke',
            scoring: 'net',
            standings_model: 'total',
            missed_round_policy: 'must_play_all',
            penalty_kind: 'worst_plus_one',
            penalty_fixed_over_par: null,
            best_n_count: null,
            course_scope: 'single_course',
            course_id: null,
            tee_box_id: null,
            status: 'active',
            created_by: 'admin',
            created_at: '2026-04-01T00:00:00Z',
            started_at: '2026-04-01T00:00:00Z',
            finished_at: null,
            group_id: null,
          },
        },
        // 2. Promise.all → league_rounds, league_players
        {
          data: [
            {
              id: 'r1',
              sequence: 1,
              label: 'Runde 1',
              course_id: null,
              tee_box_id: null,
              opens_at: '2026-06-15T04:00:00Z',
              closes_at: '2026-06-15T20:00:00Z',
              original_closes_at: '2026-06-15T20:00:00Z',
              window_overridden_at: null,
            },
          ],
        },
        { data: [] }, // league_players
        // 3. games
        {
          data: [
            {
              id: 'g1',
              status: 'finished',
              course_id: null,
              tee_box_id: null,
              league_round_id: 'r1',
              delivered_outside_window: false,
            },
          ],
        },
        { data: [] }, // scores
      ],
      {},
      { byTable: { game_players: [{ data: page1 }, { data: page2 }] } },
    );

    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');

    const delivered = snap!.rounds[0].deliveredUserIds;
    expect({ antall: delivered.length, harSide2: delivered.includes('SIDE2') }).toEqual({
      antall: 1040,
      harSide2: true,
    });
  });
});

describe('getLigaSnapshot — the earliest finished flight counts (#2214)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("counts A's first flight by ended_at, even when a later, better one comes first", async () => {
    // Two finished flights in one round, A and B in both. The read returns the
    // later flight (g2, A −1) first; the earlier one (g1, A +2) must count.
    // One hole, par 4, CH 0 → net to par = strokes − 4.
    const gp = (gameId: string, userId: string) => ({
      game_id: gameId,
      user_id: userId,
      course_handicap: 0,
      tee_gender: 'mens',
      submitted_at: '2026-06-15T18:00:00Z',
      withdrawn_at: null,
    });
    const game = (id: string, endedAt: string) => ({
      id,
      status: 'finished',
      course_id: 'c1',
      tee_box_id: 'tb1',
      league_round_id: 'r1',
      delivered_outside_window: false,
      ended_at: endedAt,
    });
    supabaseMock = buildSupabaseMock([
      {
        data: {
          id: 'l1',
          name: 'Test-liga',
          season_start: '2026-06-01',
          season_end: '2026-09-01',
          format: 'stroke',
          scoring: 'net',
          standings_model: 'total',
          missed_round_policy: 'penalty',
          penalty_kind: 'worst_plus_one',
          penalty_fixed_over_par: null,
          best_n_count: null,
          course_scope: 'single_course',
          course_id: 'c1',
          tee_box_id: 'tb1',
          status: 'active',
          created_by: 'admin',
          created_at: '2026-06-01T00:00:00Z',
          started_at: '2026-06-01T00:00:00Z',
          finished_at: null,
          group_id: null,
        },
      },
      {
        data: [
          {
            id: 'r1',
            sequence: 1,
            label: 'Runde 1',
            course_id: 'c1',
            tee_box_id: 'tb1',
            opens_at: '2026-06-15T04:00:00Z',
            closes_at: '2026-06-15T20:00:00Z',
            original_closes_at: '2026-06-15T20:00:00Z',
            window_overridden_at: null,
          },
        ],
      },
      {
        data: [
          { user_id: 'A', accepted_at: '2026-06-01T00:00:00Z', users: { name: 'A', nickname: null } },
          { user_id: 'B', accepted_at: '2026-06-01T00:00:00Z', users: { name: 'B', nickname: null } },
        ],
      },
      { data: [game('g2', '2026-06-15T18:00:00Z'), game('g1', '2026-06-15T12:00:00Z')] },
      { data: [gp('g1', 'A'), gp('g1', 'B'), gp('g2', 'A'), gp('g2', 'B')] },
      {
        data: [
          { game_id: 'g1', user_id: 'A', hole_number: 1, strokes: 6 },
          { game_id: 'g1', user_id: 'B', hole_number: 1, strokes: 5 },
          { game_id: 'g2', user_id: 'A', hole_number: 1, strokes: 3 },
          { game_id: 'g2', user_id: 'B', hole_number: 1, strokes: 5 },
        ],
      },
      { data: [{ course_id: 'c1', hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }] },
      { data: [{ id: 'tb1', par_total_mens: 4, par_total_ladies: 4, par_total_juniors: 4 }] },
    ]);

    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');

    const gamesSelect = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'select',
    );
    const aRow = snap!.standings.net!.rows.find((r) => r.userId === 'A')!;
    expect({ selectsEndedAt: String(gamesSelect!.args[0]).includes('ended_at'), aValue: aRow.value }).toEqual({
      selectsEndedAt: true,
      aValue: 2,
    });
  });
});

describe('getLigaSnapshot — flights over 1 000 games (#2214)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('reads the flight that sits on page 2 of the games read', async () => {
    // 150 players × 26 rounds is over 1 000 flights. PostgREST cuts at 1 000
    // without saying so; the flight on page 2 must still reach the round.
    const flight = (id: string) => ({
      id,
      status: 'finished',
      course_id: null,
      tee_box_id: null,
      league_round_id: 'r1',
      delivered_outside_window: false,
      ended_at: '2026-06-15T18:00:00Z',
    });
    const page1 = Array.from({ length: 1000 }, (_, i) => flight(`g${i}`));
    const page2 = [flight('gLast')];

    supabaseMock = buildSupabaseMock(
      [
        {
          data: {
            id: 'l1',
            name: 'Klubbliga',
            season_start: '2026-04-01',
            season_end: '2026-10-01',
            format: 'stroke',
            scoring: 'net',
            standings_model: 'total',
            missed_round_policy: 'must_play_all',
            penalty_kind: 'worst_plus_one',
            penalty_fixed_over_par: null,
            best_n_count: null,
            course_scope: 'single_course',
            course_id: null,
            tee_box_id: null,
            status: 'active',
            created_by: 'admin',
            created_at: '2026-04-01T00:00:00Z',
            started_at: '2026-04-01T00:00:00Z',
            finished_at: null,
            group_id: null,
          },
        },
        {
          data: [
            {
              id: 'r1',
              sequence: 1,
              label: 'Runde 1',
              course_id: null,
              tee_box_id: null,
              opens_at: '2026-06-15T04:00:00Z',
              closes_at: '2026-06-15T20:00:00Z',
              original_closes_at: '2026-06-15T20:00:00Z',
              window_overridden_at: null,
            },
          ],
        },
        { data: [] }, // league_players
        {
          data: [
            { game_id: 'gLast', user_id: 'U1', course_handicap: 18, tee_gender: 'mens', submitted_at: '2026-06-15T18:00:00Z', withdrawn_at: null },
          ],
        }, // game_players
        { data: [] }, // scores
      ],
      {},
      { byTable: { games: [{ data: page1 }, { data: page2 }] } },
    );

    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');

    const gamesRange = supabaseMock.__fromCalls.find(
      (c) => c.table === 'games' && c.method === 'range',
    );
    expect({
      flightCount: snap!.rounds[0].flightCount,
      delivered: snap!.rounds[0].deliveredUserIds,
      ranged: gamesRange !== undefined,
    }).toEqual({ flightCount: 1001, delivered: ['U1'], ranged: true });
  });
});

describe('getLigaSnapshot — simulator league (#2638)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  // One hole, par 4, CH 0. A took round 1 alone (5 strokes → +1); round 2 has
  // no flight. B is a participant who has not played. `withC` puts C in A's
  // flight (4 strokes → E), so round 1 counts in a regular league too.
  function queue(
    isSimulator: boolean,
    opts: {
      status?: string;
      withC?: boolean;
      gameStatus?: string;
      approved?: boolean;
      marker?: string;
      deliverer?: string;
    } = {},
  ) {
    const flight = opts.withC ? ['A', 'C'] : ['A'];
    return [
      {
        data: {
          id: 'l1',
          name: 'Vinterliga',
          season_start: '2026-11-02',
          season_end: '2027-02-07',
          format: 'stroke',
          scoring: 'net',
          standings_model: 'total',
          missed_round_policy: 'penalty',
          penalty_kind: 'worst_plus_one',
          penalty_fixed_over_par: null,
          best_n_count: null,
          course_scope: 'single_course_single_tee',
          course_id: 'c1',
          tee_box_id: 'tb1',
          status: opts.status ?? 'active',
          created_by: 'admin',
          created_at: '2026-11-01T00:00:00Z',
          started_at: '2026-11-01T00:00:00Z',
          finished_at: null,
          group_id: null,
          spectate_token: null,
          join_code: null,
          is_simulator: isSimulator,
          sim_settings: { green_stimp: '10', wind: 'CALM' },
        },
      },
      {
        data: [
          {
            id: 'r1',
            sequence: 1,
            label: 'Runde 1',
            course_id: 'c1',
            tee_box_id: 'tb1',
            opens_at: '2026-11-02T00:00:00Z',
            closes_at: '2026-11-15T22:59:00Z',
            original_closes_at: '2026-11-15T22:59:00Z',
            window_overridden_at: null,
            // Started with the default at stimp 9 (frozen); overridden to 12.
            sim_settings: { green_stimp: '12' },
            sim_frozen_default: { green_stimp: '9', wind: 'CALM' },
          },
          {
            id: 'r2',
            sequence: 2,
            label: 'Runde 2',
            course_id: 'c1',
            tee_box_id: 'tb1',
            opens_at: '2026-11-16T00:00:00Z',
            closes_at: '2026-11-29T22:59:00Z',
            original_closes_at: '2026-11-29T22:59:00Z',
            window_overridden_at: null,
            sim_settings: null,
            sim_frozen_default: null,
          },
        ],
      },
      {
        data: [
          { user_id: 'A', accepted_at: '2026-11-01T00:00:00Z', users: { name: 'A', nickname: null } },
          { user_id: 'B', accepted_at: '2026-11-01T00:00:00Z', users: { name: 'B', nickname: null } },
          ...(opts.withC
            ? [{ user_id: 'C', accepted_at: '2026-11-01T00:00:00Z', users: { name: 'C', nickname: null } }]
            : []),
        ],
      },
      {
        data: [
          {
            id: 'g1',
            status: opts.gameStatus ?? 'finished',
            course_id: 'c1',
            tee_box_id: 'tb1',
            league_round_id: 'r1',
            delivered_outside_window: false,
            ended_at: '2026-11-05T20:00:00Z',
          },
        ],
      },
      {
        data: flight.map((user_id) => ({
          game_id: 'g1',
          user_id,
          course_handicap: 0,
          tee_gender: 'mens',
          submitted_at: '2026-11-05T19:55:00Z',
          // #2661: the marker approved the card (a simulator card counts then).
          approved_at: opts.approved === false ? null : '2026-11-05T19:58:00Z',
          marker_user_id: opts.marker ?? null,
          submitted_by_user_id: opts.deliverer ?? null,
          withdrawn_at: null,
        })),
      },
      {
        data: flight.map((user_id) => ({ game_id: 'g1', user_id, hole_number: 1, strokes: user_id === 'A' ? 5 : 4 })),
      },
      { data: [{ course_id: 'c1', hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }] },
      { data: [{ id: 'tb1', par_total_mens: 4, par_total_ladies: 4, par_total_juniors: 4 }] },
    ];
  }

  it('a flight of one counts in a simulator league, and not in a regular one', async () => {
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const counted = async (isSimulator: boolean) => {
      supabaseMock = buildSupabaseMock(queue(isSimulator));
      const snap = await getLigaSnapshot('l1');
      const row = snap!.standings.net!.rows.find((r) => r.userId === 'A')!;
      return row.perRound.find((c) => c.roundId === 'r1')!.value;
    };
    expect({ simulator: await counted(true), regular: await counted(false) }).toEqual({
      simulator: 1,
      regular: null,
    });
  });

  it('#2661: a simulator card counts only once approved, also if the flight finished', async () => {
    supabaseMock = buildSupabaseMock(queue(true, { approved: false }));
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');
    const row = snap!.standings.net!.rows.find((r) => r.userId === 'A')!;
    expect(row.perRound.find((c) => c.roundId === 'r1')!.value).toBeNull();
  });

  it('#2661: a delivered card in an active flight waits for its marker', async () => {
    supabaseMock = buildSupabaseMock(
      queue(true, { gameStatus: 'active', approved: false, marker: 'B', deliverer: 'A' }),
    );
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');
    expect(snap!.rounds.map((r) => [r.id, r.awaitingMarker])).toEqual([
      ['r1', [{ gameId: 'g1', userId: 'A', markerUserId: 'B', submittedBy: 'A' }]],
      ['r2', []],
    ]);
    // Who delivered feeds the organiser queue (markerQueues); the read must ask for it.
    const playersSelect = supabaseMock.__fromCalls.find(
      (c) => c.table === 'game_players' && c.method === 'select',
    )?.args[0];
    expect(playersSelect).toContain('submitted_by_user_id');
  });

  // The orchestrator's check: «—» without a penalty while the window is open
  // holds only in an active simulator league. A regular league keeps today's
  // rule (in stroke play with a total it would rank the one who has not
  // played first), and a finished league never waits for anyone. B has not
  // played round 1 (closes 15.11); A's +1 is the worst, so a penalty is +2.
  describe('a round whose window is still open', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      ['an active simulator league, window open', true, 'active', '2026-11-10T12:00:00Z', false, { value: null, penalised: false }],
      ['an active simulator league, window closed', true, 'active', '2026-11-20T12:00:00Z', false, { value: 2, penalised: true }],
      ['a finished simulator league, window still open by date', true, 'finished', '2026-11-10T12:00:00Z', false, { value: 2, penalised: true }],
      ['an active regular league, window open', false, 'active', '2026-11-10T12:00:00Z', true, { value: 2, penalised: true }],
    ] as Array<[string, boolean, string, string, boolean, { value: number | null; penalised: boolean }]>)(
      '%s: the player who has not played round 1',
      async (_label, isSimulator, status, now, withC, cell) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(now));
        supabaseMock = buildSupabaseMock(queue(isSimulator, { status, withC }));
        const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
        const snap = await getLigaSnapshot('l1');
        const b = snap!.standings.net!.rows.find((r) => r.userId === 'B')!;
        const r1 = b.perRound.find((c) => c.roundId === 'r1')!;
        expect({ value: r1.value, penalised: r1.penalised }).toEqual(cell);
      },
    );
  });

  it('each round carries its effective settings, what is overridden, and whether it is locked', async () => {
    supabaseMock = buildSupabaseMock(queue(true));
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    const snap = await getLigaSnapshot('l1');
    const pick = (id: string) => {
      const r = snap!.rounds.find((round) => round.id === id)!;
      return {
        simSettings: r.simSettings,
        overriddenKeys: r.overriddenKeys,
        settingsLocked: r.settingsLocked,
      };
    };
    expect({ r1: pick('r1'), r2: pick('r2') }).toEqual({
      r1: {
        simSettings: { green_stimp: '12', wind: 'CALM' },
        overriddenKeys: ['green_stimp'],
        settingsLocked: true,
      },
      r2: {
        simSettings: { green_stimp: '10', wind: 'CALM' },
        overriddenKeys: [],
        settingsLocked: false,
      },
    });
  });
});

describe('getLigaSnapshot — the table before, the same arithmetic (#2983)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  // Rounds 1 and 2 have closed, round 3 opens. One hole, par 4, CH 0, so a
  // round value is strokes − 4. Round 1: A +2, B 0, C +1. Round 2: A −1, B +3
  // in g2, and C 0, D +1 in g2b, a second flight in round 2 (a regular league
  // needs two in a flight).
  const STROKES: Record<string, Record<string, number>> = {
    g1: { A: 6, B: 4, C: 5 },
    g2: { A: 3, B: 7 },
    g2b: { C: 4, D: 5 },
  };
  const ROUND_OF: Record<string, string> = { g1: 'r1', g2: 'r2', g2b: 'r2' };

  function queue(model: string, gameIds: string[]) {
    const round = (n: number, closes: string) => ({
      id: `r${n}`,
      sequence: n,
      label: `Runde ${n}`,
      course_id: 'c1',
      tee_box_id: 'tb1',
      opens_at: '2026-10-01T00:00:00Z',
      closes_at: closes,
      original_closes_at: closes,
      window_overridden_at: null,
    });
    const players = gameIds.flatMap((g) => Object.keys(STROKES[g]!).map((user_id) => ({ g, user_id })));
    return [
      {
        data: {
          id: 'l1',
          name: 'Test-liga',
          season_start: '2026-10-01',
          season_end: '2099-01-01',
          format: 'stroke',
          scoring: 'both',
          standings_model: model,
          missed_round_policy: 'penalty',
          penalty_kind: 'worst_plus_one',
          penalty_fixed_over_par: null,
          best_n_count: model === 'best_n' ? 1 : null,
          course_scope: 'single_course',
          course_id: 'c1',
          tee_box_id: 'tb1',
          status: 'active',
          created_by: 'admin',
          created_at: '2026-10-01T00:00:00Z',
          started_at: '2026-10-01T00:00:00Z',
          finished_at: null,
          group_id: null,
          is_simulator: false,
        },
      },
      {
        data: [
          round(1, '2026-11-01T22:59:00Z'),
          round(2, '2026-11-15T22:59:00Z'),
          round(3, '2099-01-01T22:59:00Z'),
        ],
      },
      {
        data: ['A', 'B', 'C', 'D'].map((u) => ({
          user_id: u,
          accepted_at: '2026-10-01T00:00:00Z',
          users: { name: u, nickname: null },
        })),
      },
      {
        data: gameIds.map((id, i) => ({
          id,
          status: 'finished',
          course_id: 'c1',
          tee_box_id: 'tb1',
          league_round_id: ROUND_OF[id],
          delivered_outside_window: false,
          ended_at: `2026-10-1${i}T18:00:00Z`,
        })),
      },
      {
        data: players.map(({ g, user_id }) => ({
          game_id: g,
          user_id,
          course_handicap: 0,
          tee_gender: 'mens',
          submitted_at: '2026-10-10T17:00:00Z',
          withdrawn_at: null,
        })),
      },
      {
        data: players.map(({ g, user_id }) => ({
          game_id: g,
          user_id,
          hole_number: 1,
          strokes: STROKES[g]![user_id],
        })),
      },
      { data: [{ course_id: 'c1', hole_number: 1, par_mens: 4, par_ladies: 4, par_juniors: 4, stroke_index: 1 }] },
      { data: [{ id: 'tb1', par_total_mens: 4, par_total_ladies: 4, par_total_juniors: 4 }] },
    ];
  }

  async function snapshotOf(model: string, gameIds: string[], opts?: Parameters<typeof import('./getLigaSnapshot').getLigaSnapshot>[1]) {
    supabaseMock = buildSupabaseMock(queue(model, gameIds));
    const { getLigaSnapshot } = await import('@/lib/league/getLigaSnapshot');
    return (await getLigaSnapshot('l1', opts))!;
  }

  it.each(['total', 'best_n', 'average', 'points'])(
    '%s: the table before round 2 is the table from round 1 alone',
    async (model) => {
      const withBaseline = await snapshotOf(model, ['g1', 'g2', 'g2b'], { baseline: { beforeRoundBefore: 'r3' } });
      const roundOneOnly = await snapshotOf(model, ['g1']);
      expect(withBaseline.baseline).toEqual(roundOneOnly.standings);
      // Not the same table: round 2 moved it.
      expect(withBaseline.baseline).not.toEqual(withBaseline.standings);
      // The table now is untouched by the baseline.
      const plain = await snapshotOf(model, ['g1', 'g2', 'g2b']);
      expect(withBaseline.standings).toEqual(plain.standings);
    },
  );

  it.each(['total', 'points'])('%s: the table without a flight is the table as if it was never played', async (model) => {
    const withBaseline = await snapshotOf(model, ['g1', 'g2', 'g2b'], { baseline: { withoutGameId: 'g2b' } });
    const withoutIt = await snapshotOf(model, ['g1', 'g2']);
    expect(withBaseline.baseline).toEqual(withoutIt.standings);
    expect(withBaseline.baseline).not.toEqual(withBaseline.standings);
  });

  it('without opts the snapshot has no baseline, and the round before an open one gives null', async () => {
    const plain = await snapshotOf('total', ['g1', 'g2']);
    const firstRound = await snapshotOf('total', ['g1', 'g2'], { baseline: { beforeRoundBefore: 'r1' } });
    expect({ plain: 'baseline' in plain, firstRound: firstRound.baseline }).toEqual({ plain: false, firstRound: null });
  });
});
