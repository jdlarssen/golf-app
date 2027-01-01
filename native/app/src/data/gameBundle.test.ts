// Native N3 (#1825): spill-bundelen — hent, lagre, les tilbake.
//
// Det som må holde er cache-kontrakten: en feilet refetch skal ALDRI etterlate
// spilleren uten bane midt i en runde. Derfor er «feil rører ikke forrige
// oppføring» like viktig som selve rundturen.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { BUILD_18_ROUND } from '../test/build18Payloads';
import { useFreshModules } from '../test/harness';

jest.mock('../supabase', () => require('../test/supabaseMock'));

const GAME = 'game-1';
const ME = 'user-me';

type Mocks = typeof import('../test/supabaseMock');
type Bundle = typeof import('./gameBundle');

function mocks(): Mocks {
  return require('../test/supabaseMock') as Mocks;
}

function bundleModule(): Bundle {
  return require('./gameBundle') as Bundle;
}

const GAME_ROW = {
  id: GAME,
  name: 'Torsdagsrunden',
  status: 'active',
  game_mode: 'stroke_play',
  mode_config: { foo: 1 },
  course_id: 'course-1',
  tee_box_id: 'tee-1',
  require_peer_approval: true,
  scheduled_tee_off_at: '2026-08-30T14:00:00.000Z',
  hole_from: 1,
  hole_to: 18,
  source_game_id: null,
  created_by: 'user-admin',
  score_visibility: 'live',
  tournament_id: null,
  foursomes_side1_tee_starter_user_id: null,
  foursomes_side2_tee_starter_user_id: null,
  side_tournament_enabled: true,
  // To LD-hull og ett CTP-hull: slots, ikke plasseringer.
  side_ld_count: 2,
  side_ctp_count: 1,
  side_disabled_categories: [],
  // #2255: «85 % handicap» i billetthodet.
  hcp_allowance_pct: 85,
  // #2660: a league flight's cap on the strokes; null = no cap.
  hcp_max_strokes: 32,
  // #2255: Del-knappen på billetten; satt når arrangøren har slått på live-følging.
  spectate_token: 'tok-123',
  // #2632: historien fra pressetribunen; null til runden er avsluttet og skrevet.
  round_report: 'Første avsnitt.\nAndre avsnitt.',
  courses: {
    name: 'Losby',
    // Med vilje i feil rekkefølge: bundelen skal sortere hullene.
    course_holes: [
      {
        hole_number: 2,
        par_mens: 3,
        par_ladies: 3,
        par_juniors: 3,
        stroke_index: 17,
      },
      {
        hole_number: 1,
        par_mens: 4,
        par_ladies: 5,
        par_juniors: 4,
        stroke_index: 9,
      },
    ],
  },
  tee_boxes: {
    name: 'Gul',
    length_meters: 6124,
    slope_mens: 125,
    // numeric-kolonne: PostgREST kan levere den som tekst.
    course_rating_mens: '71.5',
    par_total_mens: 72,
    slope_ladies: null,
    course_rating_ladies: null,
    par_total_ladies: null,
    slope_juniors: null,
    course_rating_juniors: null,
    par_total_juniors: null,
  },
};

const PLAYER_ROWS = [
  {
    user_id: ME,
    team_number: null,
    flight_number: 1,
    course_handicap: 12,
    tee_gender: 'mens',
    accepted_at: '2026-08-29T18:00:00.000Z',
    submitted_at: null,
    submitted_by_user_id: null,
    approved_at: '2026-08-30T16:00:00.000Z',
    approved_by_user_id: 'user-anders',
    rejection_reason: null,
    withdrawn_at: null,
    withdrawn_by_user_id: null,
    result_summary: { kind: 'placement', rank: 3, fieldSize: 12, isTeam: false },
    users: { name: 'Jørgen', nickname: 'Jøgge', is_guest: false },
  },
];

function riggFetch(gameOverrides: Record<string, unknown> = {}): void {
  const { queryStub, routeFrom } = mocks();
  routeFrom({
    games: [queryStub({ data: { ...GAME_ROW, ...gameOverrides }, error: null })],
    game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
    tournament_side_awards: [queryStub({ data: [], error: null })],
  });
}

describe('gameBundle', () => {
  useFreshModules();

  // #2632: ingen historie (null, tom eller bare mellomrom) leses som «ingen historie».
  it.each([[null], [''], ['  \n ']])('round_report %j blir roundReport null', async (raw) => {
    riggFetch({ round_report: raw });
    const { refreshGameBundle } = bundleModule();

    const fetched = await refreshGameBundle(GAME);

    expect(fetched.game.roundReport).toBeNull();
  });

  it('#2751: lagenes utslagsvalg rir med på spillet', async () => {
    riggFetch({ patsome_tee_starters: [{ team_number: 2, tee_starter_user_id: 'marte' }] });
    const { refreshGameBundle } = bundleModule();

    const fetched = await refreshGameBundle(GAME);

    expect(fetched.game.patsomeTeeStarters).toEqual([{ teamNumber: 2, teeStarterUserId: 'marte' }]);
  });

  it('#2751: et spill uten valg gir tom liste, ikke undefined', async () => {
    riggFetch();
    const { refreshGameBundle } = bundleModule();

    expect((await refreshGameBundle(GAME)).game.patsomeTeeStarters).toEqual([]);
  });

  it.each([
    [true, true],
    [undefined, false],
  ])('#3198: banens nine_holes %s blir courseNineHoles %s', async (nineHoles, expected) => {
    riggFetch({ courses: { ...GAME_ROW.courses, nine_holes: nineHoles } });
    const { refreshGameBundle } = bundleModule();

    expect((await refreshGameBundle(GAME)).courseNineHoles).toBe(expected);
  });

  // #2749: kontingentkortet og premiebordet i venterommet.
  it('#2749: kontingenten, lenka og premiebordet rir med på spillet', async () => {
    const prize = {
      category: 'placement',
      position: 1,
      description: 'Gavekort 500 kr',
      sponsor: 'Byneset Sport',
      sponsorLogoPath: null,
    };
    riggFetch({ entry_fee_kr: 250, payment_link: 'https://vipps.no/x', prizes: [prize] });
    const { refreshGameBundle } = bundleModule();

    const { game } = await refreshGameBundle(GAME);

    expect(game).toMatchObject({ entryFeeKr: 250, paymentLink: 'https://vipps.no/x', prizes: [prize] });
  });

  it('#2749: et ugyldig premiebord blir tom liste', async () => {
    riggFetch({ prizes: [{ category: 'placement', position: 9, description: '' }] });
    const { refreshGameBundle } = bundleModule();

    expect((await refreshGameBundle(GAME)).game.prizes).toEqual([]);
  });

  it('#2749: kolonnene er med i select-lista', async () => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const gamesQuery = queryStub({ data: GAME_ROW, error: null });
    routeFrom({
      games: [gamesQuery],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
    });

    await bundleModule().refreshGameBundle(GAME);

    const select = String(stepArgs(gamesQuery, 'select')[0]![0]);
    expect(select).toContain('entry_fee_kr');
    expect(select).toContain('payment_link');
    expect(select).toContain('prizes');
  });

  // Shotgun: «Fortsett runden» og billetten følger flightens egen start.
  it('starttypen rir med på spillet, og kolonnen er med i select-lista', async () => {
    riggFetch({ start_type: 'shotgun' });
    expect((await bundleModule().refreshGameBundle(GAME)).game.startType).toBe('shotgun');

    const { queryStub, routeFrom, stepArgs } = mocks();
    const gamesQuery = queryStub({ data: GAME_ROW, error: null });
    routeFrom({
      games: [gamesQuery],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
    });
    await bundleModule().refreshGameBundle(GAME);
    expect(String(stepArgs(gamesQuery, 'select')[0]![0])).toContain('start_type');
  });

  it('en rad uten starttype er første tee', async () => {
    riggFetch();
    expect((await bundleModule().refreshGameBundle(GAME)).game.startType).toBe('first_tee');
  });

  // #2840 del 3: raden til lagsiden på runden før start.
  it('#2451: tiden mellom flightene rir med på spillet, og kolonnen er i select-lista', async () => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const gamesQuery = queryStub({ data: { ...GAME_ROW, tee_interval_minutes: 12 }, error: null });
    routeFrom({
      games: [gamesQuery],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
    });
    expect((await bundleModule().refreshGameBundle(GAME)).game.teeIntervalMinutes).toBe(12);
    expect(String(stepArgs(gamesQuery, 'select')[0]![0])).toContain('tee_interval_minutes');
  });

  it('#2451: en rad uten kolonnen gir null, så billetten står uten linje', async () => {
    riggFetch();
    expect((await bundleModule().refreshGameBundle(GAME)).game.teeIntervalMinutes).toBeNull();
  });

  it('#2479: lagnavnene rir med på spillet, og kolonnen er i select-lista', async () => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const gamesQuery = queryStub({
      data: { ...GAME_ROW, team_names: { '1': 'Slicerne', '3': '  ', x: 'Feil' } },
      error: null,
    });
    routeFrom({
      games: [gamesQuery],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
    });
    expect((await bundleModule().refreshGameBundle(GAME)).game.teamNames).toEqual({ 1: 'Slicerne' });
    expect(String(stepArgs(gamesQuery, 'select')[0]![0])).toContain('team_names');
  });

  it('#2479: en rad uten kolonnen gir ingen navn, så lagene heter «Lag N»', async () => {
    riggFetch();
    expect((await bundleModule().refreshGameBundle(GAME)).game.teamNames).toEqual({});
  });

  it('#2840: påmeldingskoden og -typen rir med på spillet', async () => {
    riggFetch({ short_id: 'abcd2345', registration_type: 'team', registration_mode: 'open' });
    expect((await bundleModule().refreshGameBundle(GAME)).game).toMatchObject({
      shortId: 'abcd2345',
      registrationType: 'team',
      registrationMode: 'open',
    });
  });

  it('#2840: en rad uten dem gir null', async () => {
    riggFetch();
    expect((await bundleModule().refreshGameBundle(GAME)).game).toMatchObject({
      shortId: null,
      registrationType: null,
      registrationMode: null,
    });
  });

  it('#2840: kolonnene er med i select-lista', async () => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const gamesQuery = queryStub({ data: GAME_ROW, error: null });
    routeFrom({
      games: [gamesQuery],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
    });

    await bundleModule().refreshGameBundle(GAME);

    const select = String(stepArgs(gamesQuery, 'select')[0]![0]);
    expect(select).toContain('short_id');
    expect(select).toContain('registration_type');
    expect(select).toContain('registration_mode');
  });

  // #2283: sidekonkurransen på hullet. Hullene og cupens sidepoeng ligger i
  // bundelen, så kortet virker uten nett.
  describe('sidekonkurransen (#2283)', () => {
    it('hullene per plass rir med på spillet, og kolonnene er i select-lista', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gamesQuery = queryStub({
        data: { ...GAME_ROW, side_ld_holes: [9, null], side_ctp_holes: [7] },
        error: null,
      });
      routeFrom({
        games: [gamesQuery],
        game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
      });

      const { game } = await bundleModule().refreshGameBundle(GAME);

      expect(game.sideLdHoles).toEqual([9, null]);
      expect(game.sideCtpHoles).toEqual([7]);
      const select = String(stepArgs(gamesQuery, 'select')[0]![0]);
      expect(select).toContain('side_ld_holes');
      expect(select).toContain('side_ctp_holes');
    });

    it('et vanlig spill spør ikke etter cupens sidepoeng', async () => {
      const { queryStub, routeFrom } = mocks();
      // Ingen rute for tournament_side_awards: en spørring dit ville kastet.
      routeFrom({
        games: [queryStub({ data: GAME_ROW, error: null })],
        game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
      });

      expect((await bundleModule().refreshGameBundle(GAME)).cupSideAwards).toEqual([]);
    });

    it('en avledet cup-kamp spør ikke heller: den har ingen konkurransehull', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [
          queryStub({ data: { ...GAME_ROW, tournament_id: 'cup-1', source_game_id: 'host' }, error: null }),
          queryStub({ data: { name: 'Fourball', status: 'active', game_players: [] }, error: null }),
        ],
        game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
      });

      expect((await bundleModule().refreshGameBundle(GAME)).cupSideAwards).toEqual([]);
    });

    it('en cup-kamp får hull og poeng, uten vinnere og tellere, og beholder dem uten nett', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const awards = queryStub({
        data: [
          { kind: 'ctp', hole_number: 3, points: '2', gir_max_per_team: null },
          { kind: 'gir', hole_number: 5, points: 1.5, gir_max_per_team: 2 },
        ],
        error: null,
      });
      routeFrom({
        games: [queryStub({ data: { ...GAME_ROW, tournament_id: 'cup-1' }, error: null })],
        game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
        tournament_side_awards: [awards],
      });
      const { loadGameBundle, refreshGameBundle } = bundleModule();

      const fetched = await refreshGameBundle(GAME);

      expect(fetched.cupSideAwards).toEqual([
        { kind: 'ctp', holeNumber: 3, points: 2, girMaxPerTeam: null },
        { kind: 'gir', holeNumber: 5, points: 1.5, girMaxPerTeam: 2 },
      ]);
      expect(stepArgs(awards, 'select')[0]).toEqual(['kind, hole_number, points, gir_max_per_team']);
      expect(stepArgs(awards, 'eq')).toEqual([['tournament_id', 'cup-1']]);
      expect(stepArgs(awards, 'in')).toEqual([['kind', ['ctp', 'ld', 'gir']]]);
      expect((await loadGameBundle(GAME))?.cupSideAwards).toEqual(fetched.cupSideAwards);
    });

    it('feiler sidepoengene, står forrige bundel, så kortet ikke forsvinner midt i runden', async () => {
      const { queryStub, routeFrom } = mocks();
      const cupGame = { ...GAME_ROW, tournament_id: 'cup-1' };
      const award = { kind: 'ctp', hole_number: 3, points: 2, gir_max_per_team: null };
      routeFrom({
        games: [queryStub({ data: cupGame, error: null })],
        game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
        tournament_side_awards: [queryStub({ data: [award], error: null })],
      });
      const { loadGameBundle, refreshGameBundle } = bundleModule();
      const first = await refreshGameBundle(GAME);

      routeFrom({
        games: [queryStub({ data: cupGame, error: null })],
        game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
        tournament_side_awards: [queryStub({ data: null, error: { message: 'Network request failed' } })],
      });

      await expect(refreshGameBundle(GAME)).rejects.toThrow('Network request failed');
      expect(await loadGameBundle(GAME)).toEqual(first);
    });

    it('en bundel lagret før feltene fantes, leses som før og har ingen konkurransehull', async () => {
      const { gameBundleCacheKey, loadGameBundle, BUNDLE_PAYLOAD_VERSION } = bundleModule();
      const { contestsForHole } = require('../../../../lib/games/sideContest') as typeof import('../../../../lib/games/sideContest');
      const db = require('./db') as typeof import('./db');
      const connection = await db.getDb();
      await db.putCacheEntry(connection, {
        key: gameBundleCacheKey(GAME),
        payload: JSON.stringify({
          v: BUNDLE_PAYLOAD_VERSION,
          bundle: {
            game: { id: GAME, sideLdCount: 1, sideCtpCount: 1, sourceGameId: null, tournamentId: 'cup-1' },
            players: [],
            holes: [],
            courseName: null,
            teeBoxName: null,
            fetchedAt: '2026-11-01T10:00:00.000Z',
          },
        }),
        fetchedAt: '2026-11-01T10:00:00.000Z',
      });

      const cached = await loadGameBundle(GAME);

      expect(cached?.game.id).toBe(GAME);
      expect(cached?.game.sideCtpHoles).toBeUndefined();
      expect(cached?.cupSideAwards).toBeUndefined();
      expect(contestsForHole(cached!.game, cached!.cupSideAwards, 7)).toEqual([]);
    });
  });

  // #2749: «Startkontingent betalt» leser egen rad, i en egen spørring.
  it('#2749: myPaidAt kommer fra spillerens egen rad', async () => {
    const { queryStub, routeFrom, stepArgs, currentDeviceUserId } = mocks();
    currentDeviceUserId.mockResolvedValue(ME);
    const own = queryStub({ data: { paid_at: '2026-11-01T10:00:00.000Z' }, error: null });
    routeFrom({
      games: [queryStub({ data: GAME_ROW, error: null })],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null }), own],
    });

    const fetched = await bundleModule().refreshGameBundle(GAME);

    expect(fetched.myPaidAt).toBe('2026-11-01T10:00:00.000Z');
    expect(stepArgs(own, 'select')[0]).toEqual(['paid_at']);
    expect(stepArgs(own, 'eq')).toEqual([
      ['game_id', GAME],
      ['user_id', ME],
    ]);
  });

  it.each([
    ['en feil', { data: null, error: { message: 'nei' } }],
    ['ingen rad', { data: null, error: null }],
  ])('#2749: %s gir myPaidAt null, og bundelen hentes likevel', async (_name, result) => {
    const { queryStub, routeFrom, currentDeviceUserId } = mocks();
    currentDeviceUserId.mockResolvedValue(ME);
    routeFrom({
      games: [queryStub({ data: GAME_ROW, error: null })],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null }), queryStub(result)],
    });

    const fetched = await bundleModule().refreshGameBundle(GAME);

    expect(fetched.myPaidAt).toBeNull();
    expect(fetched.game.id).toBe(GAME);
  });

  it('#2749: uten økt spør den ikke etter egen rad', async () => {
    riggFetch();

    expect((await bundleModule().refreshGameBundle(GAME)).myPaidAt).toBeNull();
  });

  it('#2632: round_report er med i select-lista', async () => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const gamesQuery = queryStub({ data: GAME_ROW, error: null });
    routeFrom({
      games: [gamesQuery],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
    });
    const { refreshGameBundle } = bundleModule();

    await refreshGameBundle(GAME);

    expect(String(stepArgs(gamesQuery, 'select')[0]![0])).toContain('round_report');
  });

  it('K7-5: started_at er med i select-lista og kommer ut som startedAt', async () => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const gamesQuery = queryStub({
      data: { ...GAME_ROW, started_at: '2026-08-30T10:15:00.000Z' },
      error: null,
    });
    routeFrom({
      games: [gamesQuery],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
    });
    const { refreshGameBundle } = bundleModule();

    const bundle = await refreshGameBundle(GAME);

    expect(String(stepArgs(gamesQuery, 'select')[0]![0])).toContain('started_at');
    expect(bundle.game.startedAt).toBe('2026-08-30T10:15:00.000Z');
  });

  it('#3099: timezone er med i select-lista og kommer ut som timezone; en rad uten den gir ingen sone', async () => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const gamesQuery = queryStub({ data: { ...GAME_ROW, timezone: 'Asia/Dubai' }, error: null });
    routeFrom({
      games: [gamesQuery],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
    });
    const { refreshGameBundle } = bundleModule();

    const bundle = await refreshGameBundle(GAME);

    expect(String(stepArgs(gamesQuery, 'select')[0]![0])).toContain('timezone');
    expect(bundle.game.timezone).toBe('Asia/Dubai');
    riggFetch();
    expect((await refreshGameBundle(GAME)).game.timezone).toBeUndefined();
  });

  it('#3042 K17: is_round_card er med i select-lista og kommer ut som isRoundCard', async () => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const gamesQuery = queryStub({ data: { ...GAME_ROW, is_round_card: true }, error: null });
    routeFrom({
      games: [gamesQuery],
      game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
    });
    const { refreshGameBundle } = bundleModule();

    const bundle = await refreshGameBundle(GAME);

    expect(String(stepArgs(gamesQuery, 'select')[0]![0])).toContain('is_round_card');
    expect(bundle.game.isRoundCard).toBe(true);
  });

  it('henter, lagrer og leser tilbake den samme bundelen', async () => {
    riggFetch();
    const { loadGameBundle, refreshGameBundle } = bundleModule();

    const fetched = await refreshGameBundle(GAME);

    expect(fetched.game).toEqual({
      id: GAME,
      name: 'Torsdagsrunden',
      status: 'active',
      patsomeTeeStarters: [],
      gameMode: 'stroke_play',
      modeConfig: { foo: 1 },
      courseId: 'course-1',
      teeBoxId: 'tee-1',
      requirePeerApproval: true,
      scheduledTeeOffAt: '2026-08-30T14:00:00.000Z',
      holeRange: { from: 1, to: 18 },
      startType: 'first_tee',
      sourceGameId: null,
      createdBy: 'user-admin',
      scoreVisibility: 'live',
      tournamentId: null,
      cupStatus: null,
      foursomesSide1TeeStarterUserId: null,
      foursomesSide2TeeStarterUserId: null,
      sideTournamentEnabled: true,
      // #3042 K17: raden er ikke et rundekort.
      isRoundCard: false,
      sideLdCount: 2,
      sideCtpCount: 1,
      sideDisabledCategories: [],
      // #2283: raden har ingen hull valgt.
      sideLdHoles: null,
      sideCtpHoles: null,
      hcpAllowancePct: 85,
      hcpMaxStrokes: 32,
      spectateToken: 'tok-123',
      roundReport: 'Første avsnitt.\nAndre avsnitt.',
      // #2749: raden har ingen kontingent eller premier.
      entryFeeKr: 0,
      paymentLink: null,
      prizes: [],
      shortId: null,
      registrationType: null,
      registrationMode: null,
      teeIntervalMinutes: null,
      teamNames: {},
    });
    expect(fetched.courseName).toBe('Losby');
    expect(fetched.teeBoxName).toBe('Gul');
    // #2255: DINE SLAG på billetten (lengden står i bundelen, men brukes ikke lenger). CR-en er gjort om til tall.
    expect(fetched.teeRatings).toEqual({
      lengthMeters: 6124,
      slopeMens: 125,
      courseRatingMens: 71.5,
      parTotalMens: 72,
      slopeLadies: null,
      courseRatingLadies: null,
      parTotalLadies: null,
      slopeJuniors: null,
      courseRatingJuniors: null,
      parTotalJuniors: null,
    });
    expect(fetched.holes.map((h) => h.holeNumber)).toEqual([1, 2]);
    expect(fetched.players).toEqual([
      {
        userId: ME,
        name: 'Jørgen',
        // #1954 A3: profilen kunne leses (users-raden finnes).
        hasProfile: true,
        nickname: 'Jøgge',
        teamNumber: null,
        flightNumber: 1,
        // Frossen kolonne — aldri regnet om i appen.
        courseHandicap: 12,
        // #2997: raden har ikke det urundede tallet (runde startet før 0258).
        rawCourseHandicap: null,
        // #3042 K16-5: heller ikke det fulle (runde startet før 0254).
        fullCourseHandicap: null,
        teeGender: 'mens',
        // #3105: raden har ingen egen tee, så rundens tee gjelder.
        teeBoxId: null,
        teeBoxName: null,
        teeRatings: null,
        // #463: arrangør-flatene skiller bekreftet fra ubekreftet på dette feltet.
        acceptedAt: '2026-08-29T18:00:00.000Z',
        submittedAt: null,
        submittedByUserId: null,
        approvedAt: '2026-08-30T16:00:00.000Z',
        // #2262: stempelet skiller markøren fra arrangøren på denne.
        approvedByUserId: 'user-anders',
        // #2661: no marker outside a simulator league.
        markerUserId: null,
        rejectionReason: null,
        withdrawnAt: null,
        // #2358: trukket-banneret viser angre-knappen bare for eget trekk.
        withdrawnByUserId: null,
        isGuest: false,
        // #2255: plassen i stubben når runden er avsluttet.
        resultSummary: { kind: 'placement', rank: 3, fieldSize: 12, isTeam: false },
      },
    ]);

    // Rundturen: det som ligger på enheten er det samme som ble hentet.
    expect(await loadGameBundle(GAME)).toEqual(fetched);
  });

  // #3105: en spiller kan spille fra en annen tee enn runden.
  describe('spillerens egen tee (#3105)', () => {
    const RED_TEE = {
      name: 'Rød',
      length_meters: 5210,
      slope_mens: 112,
      course_rating_mens: '64.6',
      par_total_mens: 72,
      slope_ladies: null,
      course_rating_ladies: null,
      par_total_ladies: null,
      slope_juniors: null,
      course_rating_juniors: null,
      par_total_juniors: null,
    };

    it('tee_box_id, navnet og ratingen kommer med på spilleren, og select-lista har FK-hintet', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const players = queryStub({
        data: [{ ...PLAYER_ROWS[0]!, tee_box_id: 'tee-red', tee_box: RED_TEE }],
        error: null,
      });
      routeFrom({
        games: [queryStub({ data: GAME_ROW, error: null })],
        game_players: [players],
        tournament_side_awards: [queryStub({ data: [], error: null })],
      });

      const bundle = await bundleModule().fetchGameBundle(GAME);

      expect(String(stepArgs(players, 'select')[0]![0])).toContain(
        'tee_box:tee_boxes!game_players_tee_box_id_fkey(',
      );
      expect(bundle.players[0]).toMatchObject({
        teeBoxId: 'tee-red',
        teeBoxName: 'Rød',
        teeRatings: { slopeMens: 112, courseRatingMens: 64.6, parTotalMens: 72, lengthMeters: 5210 },
      });
      // Rundens tee står urørt ved siden av.
      expect(bundle.teeBoxName).toBe('Gul');
      expect(bundle.teeRatings?.slopeMens).toBe(125);
    });

    it('en rad uten egen tee gir null, ikke undefined', async () => {
      riggFetch();

      const bundle = await bundleModule().fetchGameBundle(GAME);

      expect(bundle.players[0]!.teeBoxId).toBeNull();
      expect(bundle.players[0]!.teeBoxName).toBeNull();
      expect(bundle.players[0]!.teeRatings).toBeNull();
    });
  });

  it('spør med FK-hintet på users — et bart users(...) er tvetydig og feiler', async () => {
    const { queryStub, routeFrom, stepArgs } = mocks();
    const players = queryStub({ data: PLAYER_ROWS, error: null });
    routeFrom({
      games: [queryStub({ data: GAME_ROW, error: null })],
      game_players: [players],
    });

    await bundleModule().fetchGameBundle(GAME);

    expect(String(stepArgs(players, 'select')[0]![0])).toContain(
      'users!game_players_user_id_fkey(name, nickname, is_guest)',
    );
  });

  it('gir ingen rating når spillet mangler tee (#2255)', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      games: [queryStub({ data: { ...GAME_ROW, tee_boxes: null }, error: null })],
      game_players: [
        queryStub({
          data: PLAYER_ROWS.map(({ result_summary: _drop, ...row }) => row),
          error: null,
        }),
      ],
    });

    const bundle = await bundleModule().fetchGameBundle(GAME);

    expect(bundle.teeRatings).toBeNull();
    // En rad uten kolonnen (eldre select) gir null, ikke undefined.
    expect(bundle.players[0]!.resultSummary).toBeNull();
  });

  // #2752: broen fra hull 9 til hull 10 må virke uten nett.
  describe('den andre halvdelen', () => {
    const CUP_HOST = { hole_from: 1, hole_to: 9, tournament_id: 'cup-1' };
    const SIBLING = {
      gameId: 'back9-game',
      gameMode: 'best_ball',
      holeSegment: 'back9',
      mySubmittedAt: null,
      myTeamNumber: 1,
    };
    const route = jest.fn();

    beforeEach(() => {
      route.mockReset();
      jest.doMock('./segmentSibling', () => ({ fetchSegmentSibling: route }));
    });

    it('ligger i bundelen og overlever en omstart uten nett', async () => {
      riggFetch(CUP_HOST);
      route.mockResolvedValue(SIBLING);
      const { loadGameBundle, refreshGameBundle } = bundleModule();

      const fetched = await refreshGameBundle(GAME);

      expect(route).toHaveBeenCalledWith(GAME);
      expect(fetched.segmentSibling).toEqual(SIBLING);
      expect((await loadGameBundle(GAME))?.segmentSibling).toEqual(SIBLING);
    });

    it('feiler spørsmålet, står forrige bundel, så «Lever» ikke dukker opp av seg selv', async () => {
      riggFetch(CUP_HOST);
      route.mockResolvedValue(SIBLING);
      const { loadGameBundle, refreshGameBundle } = bundleModule();
      const first = await refreshGameBundle(GAME);

      riggFetch(CUP_HOST);
      route.mockRejectedValue(new Error('Fant ikke den andre halvdelen: network'));

      await expect(refreshGameBundle(GAME)).rejects.toThrow('network');
      expect(await loadGameBundle(GAME)).toEqual(first);
    });

    it.each([
      ['et vanlig spill', {}],
      ['en halvdel uten cup', { hole_from: 1, hole_to: 9, tournament_id: null }],
      ['en avledet kamp', { ...CUP_HOST, source_game_id: 'host', hole_from: 10, hole_to: 18 }],
    ])('%s spør ikke serveren', async (_label, overrides) => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [
          queryStub({ data: { ...GAME_ROW, ...overrides }, error: null }),
          queryStub({ data: { name: 'Best ball, flight 1', status: 'active', game_players: [] }, error: null }),
        ],
        game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
      });
      const { refreshGameBundle } = bundleModule();

      const fetched = await refreshGameBundle(GAME);

      expect(route).not.toHaveBeenCalled();
      expect(fetched.segmentSibling).toBeNull();
    });

    it('en avledet kamp får navnet på kampen slagene føres i', async () => {
      const { queryStub, routeFrom } = mocks();
      const seat = (user_id: string, team_number: number | null = null, withdrawn_at: string | null = null) => ({ user_id, team_number, withdrawn_at });
      const roundQuery = queryStub({
        data: {
          name: 'Best ball, flight 1',
          status: 'active',
          game_mode: 'best_ball',
          mode_config: { team_size: 2 },
          is_round_card: false,
          scheduled_tee_off_at: '2027-05-01T08:00:00.000Z',
          game_players: [seat('nina', 2, '2027-05-01T06:00:00.000Z'), ...['kari', 'ola', 'jon'].map((id) => seat(id))],
        },
        error: null,
      });
      routeFrom({
        games: [queryStub({ data: { ...GAME_ROW, source_game_id: 'host' }, error: null }), roundQuery],
        game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
      });
      const { refreshGameBundle } = bundleModule();

      const fetched = await refreshGameBundle(GAME);

      expect(fetched.sourceGameName).toBe('Best ball, flight 1');
      expect(roundQuery.steps).toContainEqual({ method: 'eq', args: ['id', 'host'] });
      // #3174: runden matchen leser, med det den delte trekk-regelen trenger.
      expect(fetched.sourceRound).toEqual({
        status: 'active',
        gameMode: 'best_ball',
        modeConfig: { team_size: 2 },
        isRoundCard: false,
        scheduledTeeOffAt: '2027-05-01T08:00:00.000Z',
        roster: [
          { userId: 'nina', teamNumber: 2, withdrawnAt: '2027-05-01T06:00:00.000Z' },
          ...['kari', 'ola', 'jon'].map((userId) => ({ userId, teamNumber: null, withdrawnAt: null })),
        ],
      });
    });

    it('cupens status står i bundelen, og er null når den ikke kan leses', async () => {
      for (const [tournament, cupStatus] of [[{ status: 'finished' }, 'finished'], [null, null]] as const) {
        riggFetch({ tournament_id: 'cup-1', tournament });
        const { refreshGameBundle } = bundleModule();
        expect((await refreshGameBundle(GAME)).game.cupStatus).toBe(cupStatus);
      }
    });

    it('cupens lagnavn står i bundelen, og mangler når cupen ikke kan leses (#3199)', async () => {
      const cup = { status: 'active', team_1_name: 'Rød', team_2_name: 'Blå' };
      for (const [tournament, names] of [[cup, { 1: 'Rød', 2: 'Blå' }], [null, undefined]] as const) {
        riggFetch({ tournament_id: 'cup-1', tournament });
        const { refreshGameBundle } = bundleModule();
        expect((await refreshGameBundle(GAME)).game.cupTeamNames).toEqual(names);
      }
    });

    it('runden kan ikke leses: ukjent, og matchen åpnes likevel', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [
          queryStub({ data: { ...GAME_ROW, source_game_id: 'host' }, error: null }),
          queryStub({ data: null, error: { message: 'network' } }),
        ],
        game_players: [queryStub({ data: PLAYER_ROWS, error: null })],
      });
      const { refreshGameBundle } = bundleModule();

      const fetched = await refreshGameBundle(GAME);

      expect(fetched.sourceRound).toBeNull();
      expect(fetched.sourceGameName).toBeNull();
    });

    it('et vanlig spill henter ikke noe navn', async () => {
      riggFetch();
      const { refreshGameBundle } = bundleModule();

      const fetched = await refreshGameBundle(GAME);

      expect(fetched.sourceGameName).toBeNull();
      expect(fetched.sourceRound).toBeNull();
    });
  });

  // #3174: stillingen på hullsiden må virke uten nett.
  describe('matchene på rundekortet', () => {
    const CARD = { is_round_card: true, tournament_id: 'cup-1' };
    const MATCHES = { cupName: 'Vårcupen', matches: [{ id: 'match-1' }] };
    const route = jest.fn();

    beforeEach(() => {
      route.mockReset();
      jest.doMock('./roundMatches', () => ({ fetchRoundMatches: route }));
    });

    it('ligger i bundelen og overlever en omstart uten nett', async () => {
      riggFetch(CARD);
      route.mockResolvedValue(MATCHES);
      const { loadGameBundle, refreshGameBundle } = bundleModule();

      await refreshGameBundle(GAME);

      expect(route).toHaveBeenCalledWith(GAME);
      expect((await loadGameBundle(GAME))?.roundMatches).toEqual(MATCHES);
    });

    it('svarer ikke ruta, hentes runden likevel, med matchene som alt lå der', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      route.mockRejectedValue(new Error('Fant ikke matchene: network'));
      const { refreshGameBundle } = bundleModule();
      riggFetch(CARD);
      const first = await refreshGameBundle(GAME);
      expect(first.roundMatches).toBeUndefined();

      route.mockResolvedValueOnce(MATCHES);
      riggFetch(CARD);
      await refreshGameBundle(GAME);
      riggFetch({ ...CARD, status: 'finished' });
      const last = await refreshGameBundle(GAME);

      expect(last.game.status).toBe('finished');
      expect(last.roundMatches).toEqual(MATCHES);
    });

    // Spillsiden gir opp etter 12 s. Venter vi så lenge på en stilling, åpnes ikke runden.
    it('svaret kommer aldri: runden åpnes etter fire sekunder, med matchene som alt lå der', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const { refreshGameBundle } = bundleModule();
      riggFetch(CARD);
      route.mockResolvedValueOnce(MATCHES);
      await refreshGameBundle(GAME);

      jest.useFakeTimers();
      try {
        riggFetch({ ...CARD, status: 'finished' });
        route.mockReturnValue(new Promise(() => undefined));
        const opened = jest.fn();
        void refreshGameBundle(GAME).then(opened);
        await jest.advanceTimersByTimeAsync(4_100);

        expect(opened).toHaveBeenCalledTimes(1);
        const last = opened.mock.calls[0]![0];
        expect(last.game.status).toBe('finished');
        expect(last.roundMatches).toEqual(MATCHES);
      } finally {
        jest.useRealTimers();
      }
    });

    describe('runden startet mens svaret uteble', () => {
      const WITHDRAWAL = { winnerSide: 1, withdrawnUserIds: ['u'], playOnPending: false };
      const statuses = (...matches: string[]) => ({
        cupName: 'Vårcupen',
        matches: matches.map((status, i) => ({
          id: `match-${i}`,
          status: status.replace(' (trukket)', ''),
          players: [],
          withdrawal: status.endsWith('(trukket)') ? WITHDRAWAL : null,
        })),
      });
      const LOST = new Error('Fant ikke matchene: network');
      const statusOf = (bundle: { roundMatches?: { matches: { status: string }[] } | null } | undefined) =>
        bundle?.roundMatches?.matches.map((match) => match.status);

      beforeEach(() => {
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
      });

      it.each([
        ['fra før start: matchene er i gang, bortsett fra den som ble avgjort av et frafall', 'scheduled', ['active', 'scheduled']],
        ['fra en runde i gang: matchen som ikke ble med, står som ikke startet', 'active', ['scheduled', 'scheduled']],
      ])('lagret %s', async (_name, storedStatus, expected) => {
        const { loadGameBundle, refreshGameBundle } = bundleModule();
        riggFetch({ ...CARD, status: storedStatus });
        route.mockResolvedValueOnce(statuses('scheduled', 'scheduled (trukket)'));
        await refreshGameBundle(GAME);

        route.mockRejectedValue(LOST);
        // To ganger: den andre leser det den første lagret.
        for (let i = 0; i < 2; i++) {
          riggFetch({ ...CARD, status: 'active' });
          expect(statusOf(await refreshGameBundle(GAME))).toEqual(expected);
          const stored = await loadGameBundle(GAME);
          expect(stored?.game.status).toBe('active');
          expect(statusOf(stored)).toEqual(expected);
        }
      });

      it('det gjelder også etter en omstart, når bare den lagrede runden er igjen', async () => {
        const { gameBundleCacheKey, refreshGameBundle, BUNDLE_PAYLOAD_VERSION } = bundleModule();
        const db = require('./db') as typeof import('./db');
        await db.putCacheEntry(await db.getDb(), {
          key: gameBundleCacheKey(GAME),
          payload: JSON.stringify({
            v: BUNDLE_PAYLOAD_VERSION,
            bundle: { game: { id: GAME, status: 'scheduled' }, roundMatches: statuses('scheduled') },
          }),
          fetchedAt: '2026-08-01T10:00:00.000Z',
        });
        riggFetch({ ...CARD, status: 'active' });
        route.mockRejectedValue(LOST);
        expect(statusOf(await refreshGameBundle(GAME))).toEqual(['active']);
      });

      describe('en spiller trakk seg etter det lagrede svaret', () => {
        const START = '2026-08-30T14:00:00.000Z';
        const seat = (userId: string, team: 1 | 2) => ({ userId, team, withdrawnAt: null });
        const FOURBALL = [seat('a', 1), seat('b', 1), seat('c', 2), seat('d', 2)];
        const SINGLES = [seat('a', 1), seat('c', 2)];
        const before = '2026-08-30T10:00:00.000Z';
        const late = '2026-08-30T13:45:00.000Z';
        const during = '2026-08-30T15:00:00.000Z';

        it.each([
          ['i god tid: singelen er delt', 'singles_matchplay', SINGLES, { a: before }, 'scheduled', 'tied'],
          ['like før start: motstanderen vinner', 'singles_matchplay', SINGLES, { a: late }, 'scheduled', 2],
          ['fourball: makkeren kan spille alene', 'fourball_matchplay', FOURBALL, { a: before }, 'active', undefined],
          ['fourball: begge på laget trakk seg', 'fourball_matchplay', FOURBALL, { a: before, b: before }, 'scheduled', 'tied'],
          ['midt i runden: matchen var startet', 'singles_matchplay', SINGLES, { a: during }, 'active', undefined],
        ])('%s', async (_name, gameMode, players, withdrawn: Record<string, string>, status, winnerSide) => {
          const { queryStub, routeFrom } = mocks();
          const rig = (game: Record<string, unknown>, rows: Record<string, string>) =>
            routeFrom({
              games: [queryStub({ data: { ...GAME_ROW, ...CARD, scheduled_tee_off_at: START, ...game }, error: null })],
              game_players: [
                queryStub({
                  data: players.map((p) => ({ ...PLAYER_ROWS[0], user_id: p.userId, withdrawn_at: rows[p.userId] ?? null })),
                  error: null,
                }),
              ],
              tournament_side_awards: [queryStub({ data: [], error: null })],
            });
          const { refreshGameBundle } = bundleModule();
          rig({ status: 'scheduled', started_at: null }, {});
          route.mockResolvedValueOnce({
            cupName: 'Vårcupen',
            matches: [{ id: 'match-0', gameMode, modeConfig: {}, status: 'scheduled', withdrawal: null, players }],
          });
          await refreshGameBundle(GAME);

          route.mockRejectedValue(LOST);
          rig({ status: 'active', started_at: START }, withdrawn);
          const [match] = (await refreshGameBundle(GAME)).roundMatches!.matches;
          expect(match!.status).toBe(status);
          expect(match!.withdrawal?.winnerSide).toBe(winnerSide);
        });
      });

      describe('et svar som kommer etter grensen', () => {
        /** Henter runden, og gir svaret på matchene først når `answer` kalles. */
        async function fetchTooLate(refresh: Bundle['refreshGameBundle'], status: string) {
          let answer!: (value: unknown) => void;
          route.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
          riggFetch({ ...CARD, status });
          const done = refresh(GAME);
          await jest.advanceTimersByTimeAsync(4_100);
          return { bundle: await done, answer };
        }

        beforeEach(() => jest.useFakeTimers());
        afterEach(() => jest.useRealTimers());

        it('brukes av neste henting når den ikke får sitt eget svar', async () => {
          const { refreshGameBundle } = bundleModule();
          const { bundle, answer } = await fetchTooLate(refreshGameBundle, 'active');
          expect(bundle.roundMatches).toBeUndefined();
          answer(statuses('active', 'scheduled'));

          route.mockRejectedValue(LOST);
          riggFetch({ ...CARD, status: 'active' });
          expect(statusOf(await refreshGameBundle(GAME))).toEqual(['active', 'scheduled']);
        });

        it('spurt før start: matchene er i gang når runden er det', async () => {
          const { refreshGameBundle } = bundleModule();
          const { answer } = await fetchTooLate(refreshGameBundle, 'scheduled');
          answer(statuses('scheduled'));

          route.mockRejectedValue(LOST);
          riggFetch({ ...CARD, status: 'active' });
          expect(statusOf(await refreshGameBundle(GAME))).toEqual(['active']);
        });

        it('fortrenger ikke et svar det ble spurt om senere', async () => {
          const { refreshGameBundle } = bundleModule();
          const { answer } = await fetchTooLate(refreshGameBundle, 'active');
          route.mockResolvedValueOnce(statuses('finished'));
          riggFetch({ ...CARD, status: 'active' });
          await refreshGameBundle(GAME);
          answer(statuses('active'));

          route.mockRejectedValue(LOST);
          riggFetch({ ...CARD, status: 'active' });
          expect(statusOf(await refreshGameBundle(GAME))).toEqual(['finished']);
        });
      });
    });

    it('et vanlig spill spør ikke serveren', async () => {
      riggFetch();
      const { refreshGameBundle } = bundleModule();

      expect((await refreshGameBundle(GAME)).roundMatches).toBeNull();
      expect(route).not.toHaveBeenCalled();
    });
  });

  it('lar den forrige bundelen stå når en refetch feiler', async () => {
    riggFetch();
    const { loadGameBundle, refreshGameBundle } = bundleModule();
    const first = await refreshGameBundle(GAME);

    // Nettet falt: spilleren står på hull 8 og skal IKKE miste banen sin.
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      games: [queryStub({ data: null, error: { message: 'Network request failed' } })],
      game_players: [queryStub({ data: null, error: null })],
    });

    await expect(refreshGameBundle(GAME)).rejects.toThrow('Network request failed');
    expect(await loadGameBundle(GAME)).toEqual(first);
  });

  it('venter på en åpen transaksjon i stedet for å feile med «database is locked» (#1954 A4)', async () => {
    // Tavla henter bundelen og slagene samtidig: slag-seeden står i `withTxn`
    // på en egen forbindelse mens bundelen skal i cachen. Skrivingen må stå i
    // samme kø, ellers svarer enheten SQLITE_BUSY.
    riggFetch();
    const { loadGameBundle, refreshGameBundle } = bundleModule();
    const { withTxn } = require('./db') as typeof import('./db');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const openTxn = withTxn(() => gate);

    const refreshing = refreshGameBundle(GAME);
    // Gi fetchen tid til å komme fram til cache-skrivingen mens transaksjonen står.
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();

    await expect(refreshing).resolves.toMatchObject({ game: { id: GAME } });
    await openTxn;
    expect(await loadGameBundle(GAME)).toBeDefined();
  });

  it('gir undefined når spillet aldri er hentet', async () => {
    expect(await bundleModule().loadGameBundle('ukjent')).toBeUndefined();
  });

  it('leser en eldre nyttelast som «ingen cache» i stedet for å levere hull i den', async () => {
    // Slik en v1-oppføring så ut: bundelen rett i payload, uten versjon rundt
    // og uten `scoreVisibility`. Leses den som-er, går `undefined` rett inn i
    // reveal-narrowingen på leaderboardet og netto kan lekke i et reveal-spill.
    const { gameBundleCacheKey, loadGameBundle } = bundleModule();
    const db = require('./db') as typeof import('./db');
    const connection = await db.getDb();
    await db.putCacheEntry(connection, {
      key: gameBundleCacheKey(GAME),
      payload: JSON.stringify({
        game: { id: GAME, name: 'Gammel runde' },
        players: [],
        courseName: null,
        teeBoxName: null,
        holes: [],
        fetchedAt: '2026-08-01T10:00:00.000Z',
      }),
      fetchedAt: '2026-08-01T10:00:00.000Z',
    });

    expect(await loadGameBundle(GAME)).toBeUndefined();

    // ... og neste refetch skriver den om, slik at spilleren ikke sitter fast.
    riggFetch();
    const fresh = await bundleModule().refreshGameBundle(GAME);
    expect(fresh.game.scoreVisibility).toBe('live');
    expect(await bundleModule().loadGameBundle(GAME)).toEqual(fresh);
  });

  it.each([[2], [3], [6], [7], [12], [13], [14]])(
    'forkaster en v%i-nyttelast — den mangler felt koden narrower på',
    async (version: number) => {
      // v2 mangler `sideTournamentEnabled` (seksjonen ville blitt skrudd av på
      // et spill med LD/CTP); v3 mangler `acceptedAt` (hele rosteret ville stått
      // «Ikke bekreftet»); v6 mangler ratingen og plassen (#2255: billetten ville
      // stått uten faktalinje og plass); v7 mangler live-tokenet (Del-knappen
      // ville stått skjult selv om arrangøren har slått på live-følging); v14
      // mangler kontingenten og premiebordet (#2749).
      // Falsy-hull, ikke krasj — derfor bumpen.
      const { gameBundleCacheKey, loadGameBundle } = bundleModule();
      const db = require('./db') as typeof import('./db');
      const connection = await db.getDb();
      await db.putCacheEntry(connection, {
        key: gameBundleCacheKey(GAME),
        payload: JSON.stringify({ v: version, bundle: { game: { id: GAME } } }),
        fetchedAt: '2026-08-01T10:00:00.000Z',
      });

      expect(await loadGameBundle(GAME)).toBeUndefined();
    },
  );

  // Uten nett rett etter oppdateringen er den lagrede runden den eneste spilleren har.
  describe('en runde lagret av bygg 18 (versjon 16)', () => {
    async function loadStored(game: Record<string, unknown>) {
      const { gameBundleCacheKey, loadGameBundle } = bundleModule();
      const db = require('./db') as typeof import('./db');
      await db.putCacheEntry(await db.getDb(), {
        key: gameBundleCacheKey(GAME),
        payload: JSON.stringify({ ...BUILD_18_ROUND, bundle: { ...BUILD_18_ROUND.bundle, game } }),
        fetchedAt: BUILD_18_ROUND.bundle.fetchedAt,
      });
      return loadGameBundle(GAME);
    }
    const { holeSegment: _name, ...rest } = BUILD_18_ROUND.bundle.game;

    it.each([
      ['full', { from: 1, to: 18 }],
      ['front9', { from: 1, to: 9 }],
      ['back9', { from: 10, to: 18 }],
    ])('«%s» åpnes med hullene sine, og resten er urørt', async (holeSegment, holeRange) => {
      expect(await loadStored({ ...rest, holeSegment })).toEqual({
        ...BUILD_18_ROUND.bundle,
        game: { ...rest, holeRange },
      });
    });

    it.each([['range'], [undefined], [null]])('hullene «%s» kan ikke leses, så runden hentes på nytt', async (holeSegment) => {
      expect(await loadStored({ ...rest, holeSegment })).toBeUndefined();
    });
  });

  it('avviser en nyttelast fra en FREMTIDIG versjon like hardt', async () => {
    const { gameBundleCacheKey, loadGameBundle, BUNDLE_PAYLOAD_VERSION } =
      bundleModule();
    const db = require('./db') as typeof import('./db');
    const connection = await db.getDb();
    await db.putCacheEntry(connection, {
      key: gameBundleCacheKey(GAME),
      payload: JSON.stringify({
        v: BUNDLE_PAYLOAD_VERSION + 1,
        bundle: { game: { id: GAME } },
      }),
      fetchedAt: '2026-08-01T10:00:00.000Z',
    });

    expect(await loadGameBundle(GAME)).toBeUndefined();
  });

  it('kaster GameNotFoundError når spillet ikke er synlig og spilleren har en økt', async () => {
    const { queryStub, routeFrom, currentDeviceUserId } = mocks();
    currentDeviceUserId.mockResolvedValueOnce(ME);
    routeFrom({
      games: [queryStub({ data: null, error: null })],
      game_players: [queryStub({ data: [], error: null })],
    });

    const err = await bundleModule()
      .fetchGameBundle(GAME)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(require('./gameNotFound').GameNotFoundError);
    expect(String(err)).toMatch(/Fant ikke spillet/);
  });

  // #1954 Del B: utløper tokenet og fornyelsen feiler, sender supabase-js
  // anon-nøkkelen, og RLS svarer 0 rader uten feil. Uten økt er det en feil, ikke
  // et spill som er borte, ellers får et ekte medlem høre at spillet ikke finnes.
  it('uten økt er 0 rader en feil, ikke «finnes ikke»', async () => {
    const { queryStub, routeFrom, currentDeviceUserId } = mocks();
    currentDeviceUserId.mockResolvedValueOnce(null);
    routeFrom({
      games: [queryStub({ data: null, error: null })],
      game_players: [queryStub({ data: [], error: null })],
    });

    const err = await bundleModule()
      .fetchGameBundle(GAME)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(require('./gameNotFound').GameNotFoundError);
  });

  it('glemmer den lagrede bundelen for et spill som er borte', async () => {
    const { gameBundleCacheKey, loadGameBundle, forgetGameBundle, BUNDLE_PAYLOAD_VERSION } =
      bundleModule();
    const db = require('./db') as typeof import('./db');
    const connection = await db.getDb();
    await db.putCacheEntry(connection, {
      key: gameBundleCacheKey(GAME),
      payload: JSON.stringify({ v: BUNDLE_PAYLOAD_VERSION, bundle: { game: { id: GAME } } }),
      fetchedAt: '2026-08-01T10:00:00.000Z',
    });
    await db.putCacheEntry(connection, {
      key: gameBundleCacheKey('annet-spill'),
      payload: JSON.stringify({ v: BUNDLE_PAYLOAD_VERSION, bundle: { game: { id: 'annet-spill' } } }),
      fetchedAt: '2026-08-01T10:00:00.000Z',
    });

    await forgetGameBundle(GAME);

    expect(await loadGameBundle(GAME)).toBeUndefined();
    expect(await db.getCacheEntry(connection, gameBundleCacheKey('annet-spill'))).toBeDefined();
  });

  it('sender avbruddet videre til begge spørringene, og en avbrutt henting skriver ikke til cachen', async () => {
    const { queryStub, routeFrom, stepArgs, currentDeviceUserId } = mocks();
    currentDeviceUserId.mockResolvedValue(ME);
    const gameStub = queryStub({ data: GAME_ROW, error: null });
    const playersStub = queryStub({ data: [], error: null });
    routeFrom({ games: [gameStub], game_players: [playersStub] });
    const controller = new AbortController();
    controller.abort();

    const { refreshGameBundle, loadGameBundle } = bundleModule();
    await expect(refreshGameBundle(GAME, { signal: controller.signal })).rejects.toThrow();
    expect(stepArgs(gameStub, 'abortSignal')).toEqual([[controller.signal]]);
    expect(stepArgs(playersStub, 'abortSignal')).toEqual([[controller.signal]]);
    expect(await loadGameBundle(GAME)).toBeUndefined();
  });
});
