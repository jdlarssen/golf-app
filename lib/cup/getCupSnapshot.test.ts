import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * Regression test for #642: getCupSnapshot crashed with a 500 (Postgres 42703
 * `column course_holes.par does not exist`) for any cup with ≥1 match, because
 * the `course_holes` select still referenced the `par` column dropped in
 * migration 0040 (replaced by par_mens/par_ladies/par_juniors).
 *
 * The actual runtime crash only reproduces against real Postgres, so the live
 * proof is the Supabase schema check (K3). This test locks the column-name
 * contract so a revert to bare `par` fails CI: it drives a minimal 1-match cup
 * through the loader and asserts the course_holes select requests the per-gender
 * columns and never a standalone `par`.
 */

let supabaseMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => supabaseMock,
}));

describe('getCupSnapshot — course_holes par-select (#642)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('selects per-gender par columns, never the dropped `par`', async () => {
    supabaseMock = buildSupabaseMock([
      // 1. tournaments.maybeSingle
      {
        data: {
          id: 't1',
          name: 'Test-cup',
          team_1_name: 'Lag A',
          team_2_name: 'Lag B',
          points_to_win: 1,
          status: 'active',
          winner_team: null,
          created_by: 'admin',
          created_at: '2026-06-15T10:00:00Z',
          started_at: null,
          finished_at: null,
          group_id: null,
          win_points: 1,
          tie_points: 0.5,
        },
      },
      // 2. games (≥1 → triggers the course_holes fetch that used to crash)
      {
        data: [
          {
            id: 'g1',
            name: 'Test-cup – Match 1',
            status: 'finished',
            game_mode: 'singles_matchplay',
            mode_config: null,
            tournament_match_label: 'Match 1',
            course_id: 'c1',
            tee_box_id: 'tb1',
            created_at: '2026-06-15T10:05:00Z',
            hole_from: 1,
            hole_to: 18,
            source_game_id: null,
            score_visibility: 'live',
          },
        ],
      },
      // 3. tournament_side_awards (#1441, D9) — none configured for this cup.
      { data: [] },
      // 4. Promise.all → game_players, scores (both paged: they claim their entries first, in array order — #1894, #2227), course_holes
      {
        data: [
          { game_id: 'g1', user_id: 'u1', team_number: 1, course_handicap: 0, users: { name: 'Spiller 1', nickname: null } },
          { game_id: 'g1', user_id: 'u2', team_number: 2, course_handicap: 0, users: { name: 'Spiller 2', nickname: null } },
        ],
      },
      { data: [] }, // scores
      {
        data: [
          { course_id: 'c1', hole_number: 1, par_mens: 4, par_ladies: 5, par_juniors: 4, stroke_index: 1 },
        ],
      },
    ]);

    const { getCupSnapshot } = await import('@/lib/cup/getCupSnapshot');
    const snap = await getCupSnapshot('t1', 'Ukjent spiller');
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

    // #2214: the whole-cup game_players read is paged on its primary key, so a
    // cup past PostgREST's 1 000-row cap keeps every player (#2227 paged it).
    const gpCalls = supabaseMock.__fromCalls.filter((c) => c.table === 'game_players');
    expect({
      ranged: gpCalls.some((c) => c.method === 'range'),
      order: gpCalls.filter((c) => c.method === 'order').map((c) => c.args[0]),
    }).toEqual({ ranged: true, order: ['game_id', 'user_id'] });
  });
});

/**
 * #1441 (F3b): splittet-cup-dag-bunten i getCupSnapshot — best-ball-host
 * scoret på netto lagtotal (ikke matchplay-dispatch), avledet singles som
 * leser host-ens scores filtrert på sitt eget segment, D12 blind-gating
 * (reveal + ikke-finished skjuler ellers avgjørbare resultater; 'live'
 * beholder dagens oppførsel), D8 vektede poeng og D9 sidepoeng.
 *
 * Én flight-lignende fixture (3 games under samme cup) dekker alt i én
 * kjøring — se inline-kommentarer per game for hva hver rad beviser.
 */
describe('getCupSnapshot — splittet cup-dag (#1441)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function player(id: string, team: 1 | 2) {
    return { user_id: id, team_number: team, course_handicap: 0, users: { name: id, nickname: null } };
  }

  it('best-ball host (netto lagtotal), avledet singles (source_game_id + segment), D12 blind-gating, D8-vekter, D9-sidepoeng', async () => {
    supabaseMock = buildSupabaseMock([
      // 1. tournaments — win_points/tie_points 5/2 (D8, denne dagens vekter).
      {
        data: {
          id: 't1',
          name: 'Splittet cup-dag',
          team_1_name: 'Nord',
          team_2_name: 'Sør',
          points_to_win: null,
          status: 'active',
          winner_team: null,
          created_by: 'admin',
          created_at: '2026-08-06T08:00:00Z',
          started_at: '2026-08-06T09:00:00Z',
          finished_at: null,
          group_id: null,
          win_points: 5,
          tie_points: 2,
        },
      },
      // 2. games: g1 = best-ball host (back9, reveal, finished — resultatet
      //    SKAL vises + telle poeng). g2 = avledet singles (back9,
      //    source_game_id=g1, reveal, STILL active — D12 skal skjule et
      //    ellers avgjørbart resultat). g3 = greensome host (front9, LIVE
      //    default, active — dagens oppførsel: avgjort resultat vises selv
      //    om spillet ikke er finished; poengene teller uansett ikke før
      //    finished).
      {
        data: [
          {
            id: 'g1',
            name: 'Splittet cup-dag – Best ball 1',
            status: 'finished',
            game_mode: 'best_ball',
            // #1539/#1551: best_ball har ingen `allowance_pct` i mode_config —
            // allowancen bor på `games.hcp_allowance_pct` og er alt trukket fra
            // i det frosne banehandicapet.
            mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 },
            tournament_match_label: 'Best ball 1',
            course_id: 'c1',
            tee_box_id: 'tb1',
            created_at: '2026-08-06T09:00:00Z',
            hole_from: 10,
            hole_to: 18,
            source_game_id: null,
            score_visibility: 'reveal',
          },
          {
            id: 'g2',
            name: 'Splittet cup-dag – Singel 1',
            status: 'active',
            game_mode: 'singles_matchplay',
            mode_config: null,
            tournament_match_label: 'Singel 1',
            course_id: 'c1',
            tee_box_id: 'tb1',
            created_at: '2026-08-06T09:00:01Z',
            hole_from: 10,
            hole_to: 18,
            source_game_id: 'g1',
            score_visibility: 'reveal',
          },
          {
            id: 'g3',
            name: 'Splittet cup-dag – Greensome 1',
            status: 'active',
            game_mode: 'greensome_matchplay',
            mode_config: null,
            tournament_match_label: 'Greensome 1',
            course_id: 'c1',
            tee_box_id: 'tb1',
            created_at: '2026-08-06T09:00:02Z',
            hole_from: 1,
            hole_to: 9,
            source_game_id: null,
            score_visibility: 'live',
          },
        ],
      },
      // 3. tournament_side_awards (D9): ld-poeng vunnet av p6 (Nord/team1).
      {
        data: [
          { id: 'sa1', kind: 'ld', hole_number: 6, points: 3, winner_user_id: 'p6', slot: 1, gir_max_per_team: null, gir_team1_count: null, gir_team2_count: null },
        ],
      },
      // 4. Promise.all → game_players, scores (both paged: they claim their entries first, in array order — #1894, #2227), course_holes
      {
        data: [
          { game_id: 'g1', ...player('p1', 1) },
          { game_id: 'g1', ...player('p2', 1) },
          { game_id: 'g1', ...player('p3', 2) },
          { game_id: 'g1', ...player('p4', 2) },
          { game_id: 'g2', ...player('p1', 1) },
          { game_id: 'g2', ...player('p3', 2) },
          { game_id: 'g3', ...player('p5', 1) },
          { game_id: 'g3', ...player('p6', 1) },
          { game_id: 'g3', ...player('p7', 2) },
          { game_id: 'g3', ...player('p8', 2) },
        ],
      },
      {
        // g2 (avledet) har INGEN egne rader — leses fra g1 via source_game_id.
        // g3 (greensome/alternate-shot) bærer scoren kun på lagets
        // lex-min-userId («kaptein»), samme mønster som
        // computeCupMatchResult.test.ts.
        data: [
          { game_id: 'g1', user_id: 'p1', hole_number: 10, strokes: 4 },
          { game_id: 'g1', user_id: 'p2', hole_number: 10, strokes: 6 },
          { game_id: 'g1', user_id: 'p3', hole_number: 10, strokes: 5 },
          { game_id: 'g1', user_id: 'p4', hole_number: 10, strokes: 5 },
          { game_id: 'g3', user_id: 'p5', hole_number: 1, strokes: 4 },
          { game_id: 'g3', user_id: 'p7', hole_number: 1, strokes: 5 },
        ],
      },
      {
        data: [
          { course_id: 'c1', hole_number: 1, par_mens: 4, par_ladies: 5, par_juniors: 4, stroke_index: 1 },
          { course_id: 'c1', hole_number: 10, par_mens: 4, par_ladies: 5, par_juniors: 4, stroke_index: 1 },
        ],
      },
    ]);

    const { getCupSnapshot } = await import('@/lib/cup/getCupSnapshot');
    const snap = await getCupSnapshot('t1', 'Ukjent spiller');
    expect(snap).not.toBeNull();

    const byId = (id: string) => snap!.leaderboard.matches.find((m) => m.gameId === id)!;

    // g1 — best-ball host: netto lagtotal (side1 4 < side2 5), finished →
    // resultat vises OG teller D8-vektede poeng (win_points 5, ikke default 1).
    const g1 = byId('g1');
    expect(g1.result).toEqual({ winnerSide: 1, formatted: '4–5' });
    expect(g1.pointsTeam1).toBe(5);
    expect(g1.pointsTeam2).toBe(0);
    // #1497: per-side spiller-ID-er eksponert for per-spiller-regnskapet.
    expect(g1.team1UserIds).toEqual(['p1', 'p2']);
    expect(g1.team2UserIds).toEqual(['p3', 'p4']);

    // g2 — avledet singles: leser g1s scores (source_game_id) filtrert til
    // back9 (hull 10 finnes, hull 1 er utenfor scope). Scorene AVGJØR
    // matchen (p1 slår p3 på hull 10) — men reveal + active (ikke finished)
    // → D12 skjuler resultatet uansett avgjørbarhet.
    const g2 = byId('g2');
    expect(g2.result).toBeNull();
    expect(g2.pointsTeam1).toBe(0);
    expect(g2.pointsTeam2).toBe(0);

    // g3 — greensome host, 'live' (ikke reveal): dagens oppførsel bevart —
    // et avgjort resultat vises FØR finished. Poengene teller likevel ikke
    // (status !== 'finished') — points-gatingen var allerede riktig.
    const g3 = byId('g3');
    expect(g3.result).not.toBeNull();
    expect(g3.result?.winnerSide).toBe(1);
    expect(g3.pointsTeam1).toBe(0);
    expect(g3.pointsTeam2).toBe(0);

    // D9 — sidepoeng: p6 er team1 (Nord) via rosteret bygget fra g3s
    // game_players → winnerTeam utledes riktig, poengene legges til team1s
    // totalsum ovenpå match-poengene.
    expect(snap!.sideAwards).toEqual([
      { id: 'sa1', kind: 'ld', holeNumber: 6, points: 3, slot: 1, slotCount: 1, winnerUserId: 'p6', winnerTeam: 1, noWinner: false },
    ]);
    expect(snap!.leaderboard.sideAwardPoints).toEqual({ team1: 3, team2: 0 });
    // Total = g1s 5 (best-ball-seier) + 3 (sidepoeng) — g2/g3 bidrar 0.
    expect(snap!.leaderboard.team1Points).toBe(8);
    expect(snap!.leaderboard.team2Points).toBe(0);

    // #1508 — prestasjons-input for «dro ned mest». Denne fixturen er nettopp
    // dobbelttellings-fella: g2 (avledet singles) leser g1s score-rader. Kun
    // g1 slipper inn, så scoresettet telles ÉN gang. g3 (greensome) fører
    // lagball og holdes utenfor uansett.
    expect(snap!.performanceInputs.map((p) => p.gameId)).toEqual(['g1']);
    const perf = snap!.performanceInputs[0];
    // Segment-filtrert (back9): hull 1 er med i course_holes, men ikke i scope.
    // Revisjonen 20.11: par per tee følger med, så «dro ned mest» måler hver
    // spiller mot sitt eget par.
    expect(perf.holes).toEqual([
      { number: 10, par: 4, strokeIndex: 1, parByGender: { mens: 4, ladies: 5, juniors: 4 } },
    ]);
    expect(perf.players).toEqual([
      { userId: 'p1', courseHandicap: 0, teeGender: null },
      { userId: 'p2', courseHandicap: 0, teeGender: null },
      { userId: 'p3', courseHandicap: 0, teeGender: null },
      { userId: 'p4', courseHandicap: 0, teeGender: null },
    ]);
    expect(perf.scores).toHaveLength(4);
    expect(perf.scores[0]).toEqual({ userId: 'p1', holeNumber: 10, strokes: 4 });
    // ...og uten nye DB-lesinger: prestasjons-inputen bygges av data loopen
    // allerede hadde. Tabell-settet er uendret fra før #1508.
    expect(new Set(supabaseMock.__fromCalls.map((c) => c.table))).toEqual(
      new Set(['tournaments', 'games', 'tournament_side_awards', 'game_players', 'scores', 'course_holes']),
    );
  });
});

/**
 * #1489: flere vinner-plasser per (type, hull) — slot-rader med `slotCount`
 * for «1 av 3»-nummereringen — og GIR-rader som foldes ut til ett
 * leaderboard-innslag per klarte GIR per lag (poeng = teller × points, med
 * desimalpoeng bevart). Null-tellere (uregistrert) og eksplisitt 0 gir begge
 * ingen innslag.
 */
describe('getCupSnapshot — sidepoeng-slots + GIR (#1489)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ctp-slots får slotCount, GIR foldes til lag-innslag med desimalpoeng', async () => {
    supabaseMock = buildSupabaseMock([
      // 1. tournaments — default-vekter.
      {
        data: {
          id: 't1',
          name: 'Slots-cup',
          team_1_name: 'Nord',
          team_2_name: 'Sør',
          points_to_win: null,
          status: 'active',
          winner_team: null,
          created_by: 'admin',
          created_at: '2026-08-07T08:00:00Z',
          started_at: '2026-08-07T09:00:00Z',
          finished_at: null,
          group_id: null,
          win_points: 1,
          tie_points: 0.5,
        },
      },
      // 2. games: én singles-match gir rosteret (u1 → team1, u2 → team2).
      {
        data: [
          {
            id: 'g1',
            name: 'Slots-cup – Match 1',
            status: 'active',
            game_mode: 'singles_matchplay',
            mode_config: null,
            tournament_match_label: 'Match 1',
            course_id: 'c1',
            tee_box_id: 'tb1',
            created_at: '2026-08-07T09:00:00Z',
            hole_from: 1,
            hole_to: 18,
            source_game_id: null,
            score_visibility: 'live',
          },
        ],
      },
      // 3. tournament_side_awards (sortert kind/hull/slot, som .order gir):
      //    3×ctp hull 4 (slot 1 vunnet av u1/team1, slot 2 av u2/team2, slot 3
      //    uregistrert), gir hull 3 med tellere 2/0, gir hull 7 uregistrert.
      {
        data: [
          { id: 'sa1', kind: 'ctp', hole_number: 4, points: 2, winner_user_id: 'u1', slot: 1, gir_max_per_team: null, gir_team1_count: null, gir_team2_count: null },
          { id: 'sa2', kind: 'ctp', hole_number: 4, points: 2, winner_user_id: 'u2', slot: 2, gir_max_per_team: null, gir_team1_count: null, gir_team2_count: null },
          { id: 'sa3', kind: 'ctp', hole_number: 4, points: 2, winner_user_id: null, slot: 3, gir_max_per_team: null, gir_team1_count: null, gir_team2_count: null },
          { id: 'sa4', kind: 'gir', hole_number: 3, points: 1.5, winner_user_id: null, slot: 1, gir_max_per_team: 3, gir_team1_count: 2, gir_team2_count: 0 },
          { id: 'sa5', kind: 'gir', hole_number: 7, points: 1, winner_user_id: null, slot: 1, gir_max_per_team: 2, gir_team1_count: null, gir_team2_count: null },
          // #1530: arrangøren har svart «ingen vant» på hull 9 — registrert,
          // men uten vinner. Skiller seg fra sa3 (ikke tastet ennå).
          { id: 'sa6', kind: 'ld', hole_number: 9, points: 4, winner_user_id: null, no_winner: true, slot: 1, gir_max_per_team: null, gir_team1_count: null, gir_team2_count: null },
        ],
      },
      // 4. Promise.all → game_players, scores (both paged: they claim their entries first, in array order — #1894, #2227), course_holes
      {
        data: [
          { game_id: 'g1', user_id: 'u1', team_number: 1, course_handicap: 0, users: { name: 'Spiller 1', nickname: null } },
          { game_id: 'g1', user_id: 'u2', team_number: 2, course_handicap: 0, users: { name: 'Spiller 2', nickname: null } },
        ],
      },
      { data: [] }, // scores
      {
        data: [
          { course_id: 'c1', hole_number: 1, par_mens: 4, par_ladies: 5, par_juniors: 4, stroke_index: 1 },
        ],
      },
    ]);

    const { getCupSnapshot } = await import('@/lib/cup/getCupSnapshot');
    const snap = await getCupSnapshot('t1', 'Ukjent spiller');
    expect(snap).not.toBeNull();

    expect(snap!.sideAwards).toEqual([
      { id: 'sa1', kind: 'ctp', holeNumber: 4, points: 2, slot: 1, slotCount: 3, winnerUserId: 'u1', winnerTeam: 1, noWinner: false },
      { id: 'sa2', kind: 'ctp', holeNumber: 4, points: 2, slot: 2, slotCount: 3, winnerUserId: 'u2', winnerTeam: 2, noWinner: false },
      { id: 'sa3', kind: 'ctp', holeNumber: 4, points: 2, slot: 3, slotCount: 3, winnerUserId: null, winnerTeam: null, noWinner: false },
      { id: 'sa4', kind: 'gir', holeNumber: 3, points: 1.5, maxPerTeam: 3, team1Count: 2, team2Count: 0 },
      { id: 'sa5', kind: 'gir', holeNumber: 7, points: 1, maxPerTeam: 2, team1Count: null, team2Count: null },
      // #1530: «ingen vant» kommer ut som noWinner true med winnerTeam null —
      // skilt fra sa3, som er samme null-vinner men UTEN svar.
      { id: 'sa6', kind: 'ld', holeNumber: 9, points: 4, slot: 1, slotCount: 1, winnerUserId: null, winnerTeam: null, noWinner: true },
    ]);

    // team1: ctp slot 1 (2 p) + 2 × gir 1,5 p = 5. team2: ctp slot 2 (2 p) +
    // eksplisitt 0 gir = 2. Uregistrerte innslag (slot 3, gir hull 7) bidrar 0
    // — og det samme gjør «ingen vant» (sa6, 4 p som ingen får, #1530).
    expect(snap!.leaderboard.sideAwardPoints).toEqual({ team1: 5, team2: 2 });
    expect(snap!.leaderboard.team1Points).toBe(5);
    expect(snap!.leaderboard.team2Points).toBe(2);
  });
});

/**
 * #3174: one round card per group. The matches read its strokes, each on its
 * own holes, and carry their own points. The card itself is no match.
 */
describe('getCupSnapshot — rundekort med kamper på hver sine hull (#3174)', () => {
  const read = async (opts: { guestDelivered?: boolean; without?: number } = {}) => {
    const holes = Array.from({ length: 18 }, (_, i) => ({
      course_id: 'c1',
      hole_number: i + 1,
      par_mens: 4,
      par_ladies: 4,
      par_juniors: 4,
      stroke_index: i + 1,
    }));
    const game = (id: string, extra: object) => ({
      id,
      name: id,
      status: 'finished',
      game_mode: 'singles_matchplay',
      mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
      tournament_match_label: id,
      course_id: 'c1',
      tee_box_id: 'tb1',
      created_at: '2026-12-01T10:00:00Z',
      hole_from: 1,
      hole_to: 18,
      source_game_id: 'kort',
      is_round_card: false,
      cup_win_points: null,
      cup_tie_points: null,
      score_visibility: 'live',
      ...extra,
    });
    const players = (gameId: string) =>
      ['u1', 'u2'].map((user_id, i) => ({
        game_id: gameId,
        user_id,
        team_number: i + 1,
        course_handicap: 0,
        submitted_at:
          gameId === 'kort' && (user_id === 'u1' || opts.guestDelivered !== false) ? '2026-12-01T14:00:00Z' : null,
        withdrawn_at: null,
        users: { name: user_id, nickname: null },
      }));
    // u1 vinner hull 1-9, u2 vinner hull 10-18.
    const scores = holes.flatMap((h) =>
      ['u1', 'u2'].map((user_id) => ({
        game_id: 'kort',
        user_id,
        hole_number: h.hole_number,
        strokes: (user_id === 'u1') === h.hole_number <= 9 ? 4 : 5,
      })),
    ).filter((s) => !(s.user_id === 'u2' && s.hole_number === opts.without));
    supabaseMock = buildSupabaseMock([
      {
        data: {
          id: 't1',
          name: 'Cup',
          team_1_name: 'Lag A',
          team_2_name: 'Lag B',
          points_to_win: null,
          status: 'active',
          winner_team: null,
          created_by: 'admin',
          created_at: '2026-12-01T10:00:00Z',
          started_at: null,
          finished_at: null,
          group_id: null,
          win_points: 1,
          tie_points: 0.5,
        },
      },
      {
        data: [
          game('kort', {
            game_mode: 'solo_strokeplay',
            mode_config: { kind: 'solo_strokeplay', team_size: 1 },
            source_game_id: null,
            is_round_card: true,
          }),
          game('hele', { cup_win_points: 2, cup_tie_points: 1 }),
          game('forste', { hole_to: 6 }),
          game('siste', { hole_from: 13, cup_win_points: 3 }),
        ],
      },
      { data: [] },
      { data: ['kort', 'hele', 'forste', 'siste'].flatMap(players) },
      { data: scores },
      { data: holes },
    ]);

    const { getCupSnapshot } = await import('@/lib/cup/getCupSnapshot');
    return getCupSnapshot('t1', 'Ukjent spiller');
  };
  const results = (snap: Awaited<ReturnType<typeof read>>) =>
    snap!.leaderboard.matches.map((m) => [m.gameId, m.result, m.pointsTeam1, m.pointsTeam2]);

  it('et tomt hull gir samme resultat om gruppa leverte gjesten eller arrangøren avsluttet uten', async () => {
    const delivered = await read({ without: 18 });
    const finishedAnyway = await read({ without: 18, guestDelivered: false });

    expect(delivered!.roundCards[0]!.allScorecardsSubmitted).toBe(true);
    expect(finishedAnyway!.roundCards[0]!.allScorecardsSubmitted).toBe(false);
    expect(results(delivered)).toEqual(results(finishedAnyway));
    // Hull 18 teller som ikke spilt: matchen over hele runden får ingen vinner.
    expect(results(delivered)[0]).toEqual(['hele', null, 0, 0]);
    expect(results(delivered)[2]).toEqual(['siste', { winnerSide: 2, formatted: '4&2' }, 0, 3]);
  });

  it('kampene leser kortet på egne hull og egne poeng; kortet er ingen kamp', async () => {
    const snap = await read();

    expect(results(snap)).toEqual([
      ['hele', { winnerSide: 'tied', formatted: 'AS' }, 1, 1],
      ['forste', { winnerSide: 1, formatted: '4&2' }, 1, 0],
      ['siste', { winnerSide: 2, formatted: '4&2' }, 0, 3],
    ]);
    expect(snap!.leaderboard).toMatchObject({ team1Points: 2, team2Points: 4, remainingMatches: 0 });
    expect(snap!.roundCards.map((c) => [c.gameId, c.allScorecardsSubmitted])).toEqual([['kort', true]]);
  });
});

/**
 * #3174: Nina withdrew before the best ball, the other singles match started
 * without it, and the withdrawal is undone. The best ball stays decided.
 */
it('getCupSnapshot: the best ball is never played, and Nina is back in the cup', async () => {
  const game = (id: string, extra: object) => ({
    id, name: id, status: 'scheduled', game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
    tournament_match_label: id, course_id: 'c1', tee_box_id: 'tb1', created_at: '2026-12-01T10:00:00Z', hole_from: 10, hole_to: 18,
    source_game_id: null, is_round_card: false, cup_win_points: null, cup_tie_points: null, score_visibility: 'live', scheduled_tee_off_at: null, started_at: null, ...extra,
  });
  const row = (game_id: string, user_id: string, team_number: number, withdrawn_at: string | null = null) => ({
    game_id, user_id, team_number, course_handicap: 0, submitted_at: null, withdrawn_at, users: { name: user_id, nickname: null },
  });
  supabaseMock = buildSupabaseMock([
    {
      data: {
        id: 't1', name: 'Cup', team_1_name: 'Lag A', team_2_name: 'Lag B', points_to_win: null, status: 'active', winner_team: null, created_by: 'admin',
        created_at: '2026-12-01T10:00:00Z', started_at: null, finished_at: null, group_id: null, win_points: 1, tie_points: 0.5,
      },
    },
    {
      data: [
        game('best', { game_mode: 'best_ball', mode_config: { kind: 'best_ball', team_size: 2, teams_count: 2 } }),
        game('kari-per', { status: 'active', mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2, left_round_id: 'best' } }),
        // Started after the withdrawal: what shows that Nina came back.
        game('ola-nina', { source_game_id: 'best', status: 'finished', started_at: '2026-12-01T10:00:00Z' }),
      ],
    },
    { data: [] },
    {
      data: [
        row('best', 'kari', 1), row('best', 'ola', 1), row('best', 'per', 2), row('best', 'nina', 2, '2026-12-01T09:00:00Z'),
        row('kari-per', 'kari', 1), row('kari-per', 'per', 2), row('ola-nina', 'ola', 1), row('ola-nina', 'nina', 2),
      ],
    },
    { data: [] },
    { data: [] },
  ]);

  const { getCupSnapshot } = await import('@/lib/cup/getCupSnapshot');
  const snap = await getCupSnapshot('t1', 'Ukjent spiller');

  expect(snap!.leaderboard.matches.map((m) => [m.gameId, m.neverPlayed])).toEqual([
    ['best', true],
    ['kari-per', false],
    ['ola-nina', false],
  ]);
  expect(snap!.roster.team2.map((p) => [p.userId, p.withdrawn])).toEqual([['per', false], ['nina', false]]);
});

/** #3174: the withdrawal stays on the finished card, and the next round shows that Ola is back. */
it('getCupSnapshot: an undone withdrawal is marked on the scorecard that keeps it', async () => {
  const game = (id: string, extra: object) => ({
    id, name: id, status: 'scheduled', game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
    tournament_match_label: id, course_id: 'c1', tee_box_id: 'tb1', created_at: '2026-12-01T10:00:00Z', hole_from: 1, hole_to: 18,
    source_game_id: null, is_round_card: false, cup_win_points: null, cup_tie_points: null, score_visibility: 'live', scheduled_tee_off_at: null, started_at: null, ...extra,
  });
  const row = (game_id: string, user_id: string, team_number: number, withdrawn_at: string | null = null) => ({
    game_id, user_id, team_number, course_handicap: 0, submitted_at: null, withdrawn_at, users: { name: user_id, nickname: null },
  });
  const gone = '2026-12-01T09:00:00Z';
  supabaseMock = buildSupabaseMock([
    {
      data: {
        id: 't1', name: 'Cup', team_1_name: 'Lag A', team_2_name: 'Lag B', points_to_win: null, status: 'active', winner_team: null, created_by: 'admin',
        created_at: '2026-12-01T10:00:00Z', started_at: null, finished_at: null, group_id: null, win_points: 1, tie_points: 0.5,
      },
    },
    {
      data: [
        game('card-1', { is_round_card: true, status: 'finished', started_at: '2026-12-01T10:00:00Z' }),
        game('match-1', { source_game_id: 'card-1' }),
        game('card-2', { is_round_card: true }),
        game('match-2', { source_game_id: 'card-2' }),
      ],
    },
    { data: [] },
    {
      data: [
        // Kari withdrew too, and stays out.
        ...['card-1', 'match-1'].flatMap((id) => [row(id, 'ola', 1, gone), row(id, 'kari', 2, gone)]),
        ...['card-2', 'match-2'].flatMap((id) => [row(id, 'ola', 1), row(id, 'kari', 2, gone)]),
      ],
    },
    { data: [] },
    { data: [] },
  ]);

  const { getCupSnapshot } = await import('@/lib/cup/getCupSnapshot');
  const snap = await getCupSnapshot('t1', 'Ukjent spiller');

  expect(snap!.rounds.map((round) => round.players.map((p) => [p.userId, p.withdrawnAt, p.withdrawalUndone]))).toEqual([
    [['ola', gone, true], ['kari', gone, undefined]],
    [['ola', null, undefined], ['kari', gone, undefined]],
  ]);
  expect([...snap!.roster.team1, ...snap!.roster.team2].map((p) => [p.userId, p.withdrawn])).toEqual([['ola', false], ['kari', true]]);
});
