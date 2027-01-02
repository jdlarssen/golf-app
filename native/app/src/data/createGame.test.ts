// native/app/src/data/createGame.test.ts
// Opprett-flyten: rekkefølge, kolonnesett og — viktigst — hva som skjer når
// noe går galt.
//
// Tre feller har hvert sitt navn her, og alle tre har blødd i prod før:
//   • 0-rads-inserten (#667/#704) — `error == null` er ikke suksess.
//   • den foreldreløse runden (#737) — feiler spiller-inserten, MÅ games-raden
//     slettes igjen.
//   • kompensasjonen som selv feiler — da kan raden stå der, og arrangøren må
//     få vite det i stedet for et «prøv igjen» som lager runde nummer to.
//
// `routeFrom` kaster på en spørring ingen har rigget. Det brukes med vilje som
// assertion: en test som IKKE nevner `games` beviser at porten foran skrev
// ingenting.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import { miniCupPairingOf, readMiniCupConfig } from '../../../../lib/games/miniCup';
import { teeOffInstant, type GameDraft } from '../lib/wizardPayload';
import { useFreshModules } from '../test/harness';
import {
  BASE_URL,
  mockFetch,
  mockNetwork,
  respondWith,
  useWebRoute,
} from '../test/webRouteHarness';

jest.mock('../supabase', () => require('../test/supabaseMock'));

// #2215: publiseringen ber ruta sende invitasjonsvarslene. Nett-bryteren bor i
// riggen og MÅ importeres statisk (se webRouteHarness.ts).
jest.mock('./syncTriggers', () => ({
  isDeviceOnline: () => mockNetwork.online,
}));

type Mocks = typeof import('../test/supabaseMock');
type CreateGame = typeof import('./createGame');

function mocks(): Mocks {
  return require('../test/supabaseMock') as Mocks;
}

function createGame(): CreateGame {
  return require('./createGame') as CreateGame;
}

/**
 * `publishGame` med en fast runde-id. Veiviseren lager id-en selv (#1954 D2),
 * så id-en tilbake er den som ble sendt, ikke en databasen valgte.
 */
function publish(d: GameDraft): ReturnType<CreateGame['publishGame']> {
  return createGame().publishGame(d, GAME_ID);
}

const ME = 'user-me';
const MATE = 'user-mate';
const GAME_ID = 'game-new';

const inDays = (days: number): string =>
  teeOffInstant(new Date(Date.now() + days * 24 * 60 * 60 * 1000));

function draft(over: Partial<GameDraft> = {}): GameDraft {
  return {
    name: 'Torsdagsrunden',
    gameMode: 'stableford',
    courseId: 'course-1',
    teeBoxId: 'tee-1',
    teeOffAt: inDays(1),
    players: [
      { userId: ME, teeGender: 'M', teamNumber: null },
      { userId: MATE, teeGender: 'D', teamNumber: null },
    ],
    ...over,
  };
}

const ACTIVE_FORMAT = { data: { slug: 'stableford' }, error: null };
const GAME_ROW = { data: [{ id: GAME_ID }], error: null };
const PLAYER_ROWS = { data: [{ user_id: ME }, { user_id: MATE }], error: null };
/** PostgREST når RLS avviser raden. */
const RLS_ERROR = { data: null, error: { message: 'nektet', code: '42501' } };
/** Den lumske: ingen feil, men heller ingen rad. */
const ZERO_ROWS = { data: [], error: null };

describe('publishGame', () => {
  useWebRoute();

  beforeEach(() => {
    mocks().currentDeviceUserId.mockResolvedValue(ME);
    // Invitasjonsvarslene etter en vellykket publisering (#2215).
    respondWith(200, { invited: 1 });
  });

  describe('invitasjonsvarslene (#2215)', () => {
    const INVITE_URL = `${BASE_URL}/api/games/${GAME_ID}/invite-roster`;

    function rigSuccess(): void {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW)],
        game_players: [queryStub(PLAYER_ROWS)],
      });
    }

    it('kaller POST …/invite-roster én gang etter vellykket publisering', async () => {
      rigSuccess();

      expect(await publish(draft())).toEqual({ ok: true, gameId: GAME_ID });

      expect(mockFetch).toHaveBeenCalledWith(
        INVITE_URL,
        expect.objectContaining({ method: 'POST' }),
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['en 500', () => respondWith(500, { error: 'invite_failed' })],
      ['en 409', () => respondWith(409, { error: 'game_locked' })],
      ['et kall som aldri kom fram', () => mockFetch.mockRejectedValue(new Error('Network request failed'))],
    ])('svarer fortsatt ok ved %s — runden ER opprettet', async (_label, rigFailure) => {
      rigSuccess();
      rigFailure();
      const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

      // Et «prøv igjen» her ville laget runde nummer to.
      expect(await publish(draft())).toEqual({ ok: true, gameId: GAME_ID });
      expect(logged).toHaveBeenCalled();
    });

    it('venter ikke på en nettside som henger — publiseringen svarer ok etter tidsgrensen', async () => {
      jest.useFakeTimers();
      try {
        rigSuccess();
        mockFetch.mockReturnValue(new Promise(() => {}));
        const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
        const { BEST_EFFORT_WAIT_MS } = require('./bestEffortCall') as typeof import('./bestEffortCall');

        let result: unknown;
        const pending = publish(draft()).then((r) => {
          result = r;
        });

        await jest.advanceTimersByTimeAsync(BEST_EFFORT_WAIT_MS);
        await pending;
        expect(result).toEqual({ ok: true, gameId: GAME_ID });
        expect(logged).toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('kaller den ikke når games-inserten feilet', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(RLS_ERROR)],
      });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'rls_denied',
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('kaller den ikke når spiller-inserten feilet og runden ble rullet tilbake', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW), queryStub({ data: [{ id: GAME_ID }], error: null })],
        game_players: [queryStub({ data: null, error: { message: 'nei' } })],
      });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'db_players',
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('«Minn gjengen på runden» (#2450)', () => {
    it('bryteren av lagres som evening_reminder = false i inserten', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [queryStub(PLAYER_ROWS)],
      });

      expect(await publish(draft({ eveningReminder: false }))).toEqual({ ok: true, gameId: GAME_ID });
      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row.evening_reminder).toBe(false);
    });
  });

  describe('«Hull» (#3198)', () => {
    const match = draft({
      gameMode: 'singles_matchplay',
      holeChoice: 'back9',
      players: [
        { userId: ME, teeGender: 'M', teamNumber: 1 },
        { userId: MATE, teeGender: 'D', teamNumber: 2 },
      ],
    });
    const backNine = { hole_from: 10, hole_to: 18, hole_segment: 'back9' };
    const EIGHTEEN = { data: { nine_holes: false }, error: null };

    it('«Siste ni» på en bane med ni hull lagres som alle 18, som på nettet', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const insert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub({ data: { slug: 'singles_matchplay' }, error: null })],
        courses: [queryStub({ data: { nine_holes: true }, error: null })],
        games: [insert],
        game_players: [queryStub(PLAYER_ROWS)],
      });
      expect(await publish(match)).toEqual({ ok: true, gameId: GAME_ID });
      expect(stepArgs(insert, 'insert')[0]![0]).toMatchObject({ hole_from: 1, hole_to: 18, hole_segment: 'full' });
    });

    it.each([
      ['en feil fra databasen', 'permission denied', 'db_game'],
      ['en feil uten tekst', '', 'db_game'],
      ['uten nett', 'TypeError: Network request failed', 'offline'],
    ])('svarer ikke banen, lagres ingen runde: %s', async (_label, message, expected) => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
      const lookup = queryStub({ data: null, error: { message } });
      routeFrom({ courses: [lookup] });
      expect(await publish(match)).toMatchObject({ ok: false, error: expected });
      expect(stepArgs(lookup, 'retry')).toEqual([[false]]);
      expect(logged).toHaveBeenCalled();
    });

    it('står ikke banen der lenger, svarer lagringen med feil', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const insert = queryStub({ data: null, error: { code: '23503', message: 'violates foreign key constraint' } });
      routeFrom({
        formats: [queryStub({ data: { slug: 'singles_matchplay' }, error: null })],
        courses: [queryStub({ data: null, error: null })],
        games: [insert],
      });
      expect(await publish(match)).toMatchObject({ ok: false, error: 'db_game' });
      expect(stepArgs(insert, 'insert')[0]![0]).toMatchObject(backNine);
    });

    it('sideturneringen lagres med kategoriene som ikke teller over ni hull, slått av', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const insert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub({ data: { slug: 'singles_matchplay' }, error: null })],
        courses: [queryStub(EIGHTEEN)],
        games: [insert],
        game_players: [queryStub(PLAYER_ROWS)],
      });
      await publish({ ...match, sideTournamentEnabled: true, sideLdCount: 1 });
      const saved = stepArgs(insert, 'insert')[0]![0] as { side_disabled_categories: string[] };
      expect(saved).toMatchObject({ side_tournament_enabled: true, side_ld_count: 1 });
      expect(saved.side_disabled_categories).toContain('best_netto_18');
      expect(saved.side_disabled_categories).not.toContain('longest_drive');
    });

    it('alle tre kolonnene lagres, også når et nytt forsøk er en UPDATE (triggeren i 0274 hjelper bare INSERT)', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const insert = queryStub({
        data: null,
        error: { message: 'duplicate key value violates unique constraint "games_pkey"', code: '23505' },
      });
      const update = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub({ data: { slug: 'singles_matchplay' }, error: null })],
        courses: [queryStub(EIGHTEEN)],
        games: [insert, update],
        game_players: [queryStub(PLAYER_ROWS), queryStub(PLAYER_ROWS)],
      });
      await createGame().publishGame(match, GAME_ID);
      expect(stepArgs(insert, 'insert')[0]![0]).toMatchObject(backNine);
      expect(stepArgs(update, 'update')[0]![0]).toMatchObject(backNine);
    });

    it('et sidehull runden ikke spiller, stopper publiseringen', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub({ data: { slug: 'singles_matchplay' }, error: null })],
        courses: [queryStub(EIGHTEEN)],
      });
      expect(
        await publish({ ...match, sideTournamentEnabled: true, sideLdCount: 1, sideLdHoles: [4] }),
      ).toEqual({ ok: false, error: 'bad_side_ld_holes' });
    });
  });

  describe('«Nå» og «Shotgun-start» (#3097 PR 4)', () => {
    const START_URL = `${BASE_URL}/api/games/${GAME_ID}/start`;

    it('«Nå»: tee-off er publiseringsøyeblikket, start_type står, og runden startes etterpå', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [queryStub(PLAYER_ROWS)],
      });
      const before = Date.now();

      expect(await publish(draft({ teeOffNow: true, teeOffAt: null, startType: 'shotgun' }))).toEqual({
        ok: true,
        gameId: GAME_ID,
      });

      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      const teeOff = new Date(row.scheduled_tee_off_at as string).getTime();
      expect(teeOff).toBeGreaterThanOrEqual(before);
      expect(teeOff).toBeLessThanOrEqual(Date.now());
      expect(row.start_type).toBe('shotgun');
      // «Nå» kan ikke gjentas, og er privat (nettets regler).
      expect(row.repeat_weekly).toBe(false);
      // #2450: påminnelsen står på når utkastet ikke sier noe (kolonnens standard).
      expect(row.evening_reminder).toBe(true);
      expect(row.registration_mode).toBe('invite_only');
      expect(mockFetch).toHaveBeenCalledWith(START_URL, expect.objectContaining({ method: 'POST' }));
    });

    it('#3099: runden lagres med telefonens sone, og klokka leses i den', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [queryStub(PLAYER_ROWS)],
      });

      expect(await publish(draft({ timezone: 'Asia/Dubai' }))).toEqual({ ok: true, gameId: GAME_ID });

      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row.timezone).toBe('Asia/Dubai');
    });

    it('#3099: uten gyldig sone lagres runden med Oslo, som appbygg 16 og 17', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [queryStub(PLAYER_ROWS)],
      });

      expect(await publish(draft({ timezone: 'Mars/Olympus' }))).toEqual({ ok: true, gameId: GAME_ID });

      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row.timezone).toBe('Europe/Oslo');
    });

    it('«Senere»: ingen start etterpå, og start_type er fra første tee', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [queryStub(PLAYER_ROWS)],
      });

      expect(await publish(draft())).toEqual({ ok: true, gameId: GAME_ID });

      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row.start_type).toBe('first_tee');
      expect(mockFetch).not.toHaveBeenCalledWith(START_URL, expect.anything());
    });

    it('#3097 PR 5: en spiller uten lag på en åpen runde lagres med tomt lag og tom flight, som på nettet', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const playersInsert = queryStub(PLAYER_ROWS);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW)],
        game_players: [playersInsert],
      });

      const result = await publish(
        draft({
          gameMode: 'best_ball',
          registrationMode: 'open',
          players: [
            { userId: ME, teeGender: 'M', teamNumber: 1 },
            { userId: MATE, teeGender: 'D', teamNumber: null },
          ],
        }),
      );
      expect(result).toEqual({ ok: true, gameId: GAME_ID });
      const rows = stepArgs(playersInsert, 'insert')[0]![0] as Record<string, unknown>[];
      expect(rows.map((r) => [r.user_id, r.team_number, r.flight_number])).toEqual([
        [ME, 1, 1],
        [MATE, null, null],
      ]);
    });

    it('#3097 PR 5: «Tid mellom flightene» står i innlegget, 10 uten valg', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const first = queryStub(GAME_ROW);
      const second = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT), queryStub(ACTIVE_FORMAT)],
        games: [first, second],
        game_players: [queryStub(PLAYER_ROWS), queryStub(PLAYER_ROWS)],
      });

      expect(await publish(draft())).toEqual({ ok: true, gameId: GAME_ID });
      expect(await publish(draft({ teeIntervalMinutes: 12 }))).toEqual({ ok: true, gameId: GAME_ID });

      const row = (stub: typeof first) => stepArgs(stub, 'insert')[0]![0] as Record<string, unknown>;
      expect(row(first).tee_interval_minutes).toBe(10);
      expect(row(second).tee_interval_minutes).toBe(12);
    });

    it('en start som feiler, gjør aldri publiseringen til en feil', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW)],
        game_players: [queryStub(PLAYER_ROWS)],
      });
      respondWith(409, { error: 'unconfirmed_players' });
      const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

      expect(await publish(draft({ teeOffNow: true, teeOffAt: null }))).toEqual({ ok: true, gameId: GAME_ID });
      expect(logged).toHaveBeenCalled();
    });
  });

  describe('gullstien', () => {
    it('skriver webbens kolonnesett på games og gir id-en tilbake', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [queryStub(PLAYER_ROWS)],
      });

      expect(await publish(draft())).toEqual({
        ok: true,
        gameId: GAME_ID,
      });

      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row).toMatchObject({
        name: 'Torsdagsrunden',
        course_id: 'course-1',
        tee_box_id: 'tee-1',
        game_mode: 'stableford',
        // #2940: nye spill teller tilbake etter regelboka.
        mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard', countback: 'rulebook' },
        // Publisering gir 'scheduled', aldri 'active' — runden startes for seg.
        status: 'scheduled',
        created_by: ME,
        started_at: null,
        registration_mode: 'invite_only',
        entry_fee_kr: 0,
        payment_link: null,
        prizes: [],
        side_tournament_enabled: false,
        side_ld_count: 0,
        side_ctp_count: 0,
        side_disabled_categories: [],
        group_id: null,
        tournament_id: null,
        // #2460: av når utkastet ikke slo den på.
        repeat_weekly: false,
      });
      expect(typeof row.scheduled_tee_off_at).toBe('string');
      // Uten `.select()` finnes det ikke noe radantall å sjekke (trap 2).
      expect(stepArgs(gameInsert, 'select')).toEqual([['id']]);
      // Profilsperren står ved start (#2441), ikke her.
      expect(mocks().supabase.rpc).not.toHaveBeenCalled();
    });

    it('#2460: lagrer «Gjenta hver uke» når utkastet har den på', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [queryStub(PLAYER_ROWS)],
      });

      expect(await publish(draft({ repeatWeekly: true }))).toEqual({ ok: true, gameId: GAME_ID });
      expect(stepArgs(gameInsert, 'insert')[0]![0]).toMatchObject({ repeat_weekly: true });
    });

    // #463: din egen rad er bekreftet, de andres er «Ikke bekreftet» til de
    // selv sier ja. Regelen er delt kode (`acceptedAtForActor`).
    it('bekrefter din egen rad og lar de andre stå ubekreftet', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const playerInsert = queryStub(PLAYER_ROWS);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW)],
        game_players: [playerInsert],
      });

      await publish(draft());

      const rows = stepArgs(playerInsert, 'insert')[0]![0] as Record<
        string,
        unknown
      >[];
      expect(rows).toHaveLength(2);
      expect(typeof rows[0]!.accepted_at).toBe('string');
      expect(rows[1]!.accepted_at).toBeNull();
    });

    it('bærer tee-kjønn per spiller og lar banehandicapet stå åpent', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const playerInsert = queryStub(PLAYER_ROWS);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW)],
        game_players: [playerInsert],
      });

      await publish(draft());

      const rows = stepArgs(playerInsert, 'insert')[0]![0] as Record<
        string,
        unknown
      >[];
      expect(rows[0]).toMatchObject({
        game_id: GAME_ID,
        user_id: ME,
        tee_gender: 'mens',
        team_number: null,
        flight_number: null,
        // Fryses ved start (D5), ikke ved opprettelse.
        course_handicap: null,
      });
      expect(rows[1]).toMatchObject({ user_id: MATE, tee_gender: 'ladies' });
    });

    // #3105: spillerens egen tee. `null` = rundens tee, også når utkastet peker på den.
    it('bærer spillerens egen tee, og lagrer rundens tee som null', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const playerInsert = queryStub({ data: [{ user_id: 'a' }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW)],
        game_players: [playerInsert],
      });

      await publish(
        draft({
          players: [
            { userId: 'a', teeGender: 'M', teamNumber: null, teeBoxId: 'tee-red' },
            { userId: 'b', teeGender: 'M', teamNumber: null, teeBoxId: 'tee-1' },
            { userId: 'c', teeGender: 'M', teamNumber: null, teeBoxId: null },
            { userId: 'd', teeGender: 'M', teamNumber: null },
          ],
        }),
      );

      const rows = stepArgs(playerInsert, 'insert')[0]![0] as Record<string, unknown>[];
      expect(rows.map((r) => [r.user_id, r.tee_box_id])).toEqual([
        ['a', 'tee-red'],
        ['b', null],
        ['c', null],
        ['d', null],
      ]);
    });

    it('sender lag-numrene videre for en lag-modus, og holder tee-settet på riktig spiller', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const playerInsert = queryStub({ data: [{ user_id: 'a' }], error: null });
      routeFrom({
        formats: [queryStub({ data: { slug: 'best_ball' }, error: null })],
        games: [queryStub(GAME_ROW)],
        game_players: [playerInsert],
      });

      await publish(
        draft({
          gameMode: 'best_ball',
          players: [
            { userId: 'a', teeGender: 'M', teamNumber: 1 },
            { userId: 'b', teeGender: 'D', teamNumber: 2 },
            { userId: 'c', teeGender: 'J', teamNumber: 1 },
            { userId: 'd', teeGender: 'M', teamNumber: 2 },
          ],
        }),
      );

      const rows = stepArgs(playerInsert, 'insert')[0]![0] as Record<
        string,
        unknown
      >[];
      expect(rows.map((r) => [r.user_id, r.team_number, r.flight_number])).toEqual([
        ['a', 1, 1],
        ['c', 1, 1],
        ['b', 2, 1],
        ['d', 2, 1],
      ]);
      // Lag-modus stokker om på spillerne: `orderedSlots` sorterer på lag, så
      // raden på plass 2 er `c`, ikke `b`. Tee-settet må følge SPILLEREN og
      // ikke plassen — et indeks-basert oppslag ville gitt `c` damens tee.
      expect(rows.map((r) => [r.user_id, r.tee_gender])).toEqual([
        ['a', 'mens'],
        ['c', 'juniors'],
        ['b', 'ladies'],
        ['d', 'mens'],
      ]);
    });

    // #2479: lagnavnene fra lagkortene går i `team_names`, trimmet, bare for lag med spillere.
    it('#2479: skriver lagnavnene i team_names, og et lag uten spillere tas ikke med', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub({ data: { slug: 'best_ball' }, error: null })],
        games: [gameInsert],
        game_players: [queryStub({ data: [{ user_id: 'a' }], error: null })],
      });

      await publish(
        draft({
          gameMode: 'best_ball',
          players: [
            { userId: 'a', teeGender: 'M', teamNumber: 1 },
            { userId: 'b', teeGender: 'M', teamNumber: 2 },
            { userId: 'c', teeGender: 'M', teamNumber: 1 },
            { userId: 'd', teeGender: 'M', teamNumber: 2 },
          ],
          teamNames: { 1: '  Slicerne ', 2: '', 3: 'Ingen spillere' },
        }),
      );

      expect(stepArgs(gameInsert, 'insert')[0]![0]).toMatchObject({ team_names: { '1': 'Slicerne' } });
    });

    it('#2479: et lagnavn på to tegn stopper publiseringen før skrivingen', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub({ data: { slug: 'best_ball' }, error: null })],
        games: [gameInsert],
        game_players: [queryStub({ data: [{ user_id: 'a' }], error: null })],
      });

      expect(
        await publish(
          draft({
            gameMode: 'best_ball',
            players: [
              { userId: 'a', teeGender: 'M', teamNumber: 1 },
              { userId: 'b', teeGender: 'M', teamNumber: 1 },
            ],
            teamNames: { 1: 'Ab' },
          }),
        ),
      ).toEqual({ ok: false, error: 'team_name_too_short' });
      expect(stepArgs(gameInsert, 'insert')).toEqual([]);
    });

    // #2314: et nytt wolf-spill går etter catch-up-regelen på de siste hullene.
    it('stempler catch-up-regelen på et nytt wolf-spill', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub({ data: { slug: 'wolf' }, error: null })],
        games: [gameInsert],
        game_players: [queryStub({ data: [{ user_id: 'a' }], error: null })],
      });

      await publish(
        draft({
          gameMode: 'wolf',
          players: [
            { userId: 'a', teeGender: 'M', teamNumber: null },
            { userId: 'b', teeGender: 'M', teamNumber: null },
            { userId: 'c', teeGender: 'M', teamNumber: null },
            { userId: 'd', teeGender: 'M', teamNumber: null },
          ],
        }),
      );

      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row).toMatchObject({
        game_mode: 'wolf',
        mode_config: { kind: 'wolf', wolf_rotation: 'catch_up' },
      });
    });

    // #2755: nettets veiviser lagrer Nassau med `ranking: 'net_to_par'` på nye spill.
    it.each(['net', 'gross'] as const)('stempler net_to_par på et nytt nassau-spill (%s)', async (scoring) => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub({ data: { slug: 'nassau' }, error: null })],
        games: [gameInsert],
        game_players: [queryStub({ data: [{ user_id: 'a' }], error: null })],
      });

      await publish(
        draft({
          gameMode: 'nassau',
          setup: { nassauScoring: scoring },
          players: [
            { userId: 'a', teeGender: 'M', teamNumber: null },
            { userId: 'b', teeGender: 'M', teamNumber: null },
          ],
        }),
      );

      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row).toMatchObject({
        game_mode: 'nassau',
        mode_config: { kind: 'nassau', team_size: 1, nassau_scoring: scoring, ranking: 'net_to_par', countback: 'rulebook' },
      });
    });

    it('skriver sideturneringens slots når bryteren står på', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [queryStub(PLAYER_ROWS)],
      });

      await publish(
        draft({ sideTournamentEnabled: true, sideLdCount: 1, sideCtpCount: 2 }),
      );

      expect(stepArgs(gameInsert, 'insert')[0]![0]).toMatchObject({
        side_tournament_enabled: true,
        side_ld_count: 1,
        side_ctp_count: 2,
        side_disabled_categories: [],
        // Uten valgte hull: kolonnene står tomme, som før #2283.
        side_ld_holes: null,
        side_ctp_holes: null,
      });
    });

    it('#2283: skriver hullet for hver plass, med null for en plass uten hull', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [queryStub(PLAYER_ROWS)],
      });

      await publish(
        draft({
          sideTournamentEnabled: true,
          sideLdCount: 1,
          sideCtpCount: 2,
          sideLdHoles: [9],
          sideCtpHoles: [null, 7],
        }),
      );

      expect(stepArgs(gameInsert, 'insert')[0]![0]).toMatchObject({
        side_ld_holes: [9],
        side_ctp_holes: [null, 7],
      });
    });

    it('#2283: to plasser på samme hull nektes før noe skrives', async () => {
      const { routeFrom, queryStub } = mocks();
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)] });
      expect(
        await publish(draft({ sideTournamentEnabled: true, sideCtpCount: 2, sideCtpHoles: [7, 7] })),
      ).toEqual({ ok: false, error: 'bad_side_ctp_holes' });
    });
  });

  // #2753: en klubbturnering hører til klubben og kan publiseres uten spillere.
  describe('klubbturnering (#2753)', () => {
    const CLUB = 'club-1';

    it('skriver klubben på runden, og ingen spillerrader når lista er tom', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      // Ingen `game_players` rigget: en spørring dit ville kastet.
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)], games: [gameInsert] });

      expect(await publish(draft({ groupId: CLUB, players: [] }))).toEqual({ ok: true, gameId: GAME_ID });
      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row).toMatchObject({
        group_id: CLUB,
        registration_mode: 'invite_only',
        registration_type: 'solo',
        tournament_id: null,
      });
      expect(mockFetch.mock.calls.map((c) => c[0])).toContain(
        `${BASE_URL}/api/games/${GAME_ID}/invite-roster`,
      );
    });

    it('skriver de valgte medlemmene som før', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const players = queryStub({ data: [{ user_id: MATE }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW)],
        game_players: [players],
      });

      const clubDraft = draft({ groupId: CLUB, players: [{ userId: MATE, teeGender: 'D', teamNumber: null }] });
      expect(await publish(clubDraft)).toEqual({ ok: true, gameId: GAME_ID });
      const rows = stepArgs(players, 'insert')[0]![0] as { user_id: string }[];
      expect(rows.map((r) => r.user_id)).toEqual([MATE]);
    });

    it('uten klubb er tom liste fortsatt en feil, og ingenting skrives', async () => {
      const { routeFrom } = mocks();
      routeFrom({});
      const result = await publish(draft({ groupId: null, players: [] }));
      expect(result.ok).toBe(false);
    });

    it('et nytt forsøk med tom liste fjerner spillerne et tidligere forsøk lagret', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const clear = queryStub({ data: [{ user_id: MATE }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [
          queryStub({ data: null, error: { message: 'duplicate key value violates unique constraint "games_pkey"', code: '23505' } }),
          queryStub(GAME_ROW),
        ],
        game_players: [clear],
      });

      expect(await publish(draft({ groupId: CLUB, players: [] }))).toEqual({ ok: true, gameId: GAME_ID });
      expect(stepArgs(clear, 'delete')).toHaveLength(1);
      expect(stepArgs(clear, 'eq')).toEqual([['game_id', GAME_ID]]);
      expect(stepArgs(clear, 'not')).toEqual([]);
    });
  });

  // #3097 PR 2: «Plasser og frist» på «Klar?» lagres på runden, med nettets
  // regler: fristen bare ved åpen påmelding og godkjenning, og før tee-off (U13).
  describe('plasser og frist (#3097 PR 2)', () => {
    // Tee-off om tre dager, så en frist om to ligger før.
    const openDraft = (over: Partial<GameDraft> = {}) =>
      draft({ registrationMode: 'open', registrationType: 'solo', teeOffAt: inDays(3), ...over });

    it('åpen påmelding: plassene, fristen og ventelista står på runden', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)], games: [gameInsert], game_players: [queryStub(PLAYER_ROWS)] });
      const deadline = inDays(2);

      expect(
        await publish(openDraft({ registrationCap: 8, signupDeadlineAt: deadline, waitlistEnabled: false })),
      ).toEqual({ ok: true, gameId: GAME_ID });
      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row).toMatchObject({
        registration_mode: 'open',
        registration_cap: 8,
        signup_deadline: deadline,
        waitlist_enabled: false,
      });
    });

    it('uten valg: ingen grense, ingen frist, og ventelista på', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)], games: [gameInsert], game_players: [queryStub(PLAYER_ROWS)] });

      await publish(openDraft());
      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row).toMatchObject({ registration_cap: null, signup_deadline: null, waitlist_enabled: true });
    });

    it('en privat runde får aldri en frist, selv om utkastet har en', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub(GAME_ROW);
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)], games: [gameInsert], game_players: [queryStub(PLAYER_ROWS)] });

      await publish(draft({ signupDeadlineAt: inDays(2) }));
      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row.signup_deadline).toBeNull();
    });

    it('en frist etter tee-off stoppes før noe skrives', async () => {
      const { queryStub, routeFrom } = mocks();
      // Bare formatsjekken: et innlegg i `games` ville kastet.
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)] });
      const result = await publish(openDraft({ signupDeadlineAt: inDays(30) }));
      expect(result).toMatchObject({ ok: false, error: 'signup_deadline_after_tee_off' });
    });

    // #3199: fristen kan gå ut mens arrangøren fyller ut resten.
    it('en frist som er gått ut, stoppes før noe skrives', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)] });
      const result = await publish(openDraft({ signupDeadlineAt: new Date(Date.now() - 60_000).toISOString() }));
      expect(result).toMatchObject({ ok: false, error: 'signup_deadline_passed' });
    });
  });

  // #3097: en gjesterad stoppes av 0115 for en innlogget klient, så den går til
  // ruta etter innlegget. E-postene sendes etter gjestene, best-effort.
  describe('gjester og e-post (#3097)', () => {
    const GUEST = 'user-guest';
    const GUEST_URL = `${BASE_URL}/api/games/${GAME_ID}/guest-players`;
    const INVITE_URL = `${BASE_URL}/api/games/${GAME_ID}/invite`;
    const ROSTER_URL = `${BASE_URL}/api/games/${GAME_ID}/invite-roster`;

    const withGuest = (over: Partial<GameDraft> = {}): GameDraft =>
      draft({
        players: [
          { userId: ME, teeGender: 'M', teamNumber: null },
          { userId: GUEST, teeGender: 'D', teamNumber: null, isGuest: true },
        ],
        ...over,
      });

    /** Svar per rute: [status, kropp]. En rute som ikke står her, svarer 200 {}. */
    function routes(answers: Record<string, [number, unknown] | 'network'>): void {
      mockFetch.mockImplementation(async (url: string) => {
        const answer = answers[url];
        if (answer === 'network') throw new TypeError('Network request failed');
        const [status, body] = answer ?? [200, {}];
        return new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      });
    }

    const calledUrls = () => mockFetch.mock.calls.map((c) => c[0] as string);
    const bodyFor = (url: string) =>
      JSON.parse(String((mockFetch.mock.calls.find((c) => c[0] === url)![1] as RequestInit).body));

    it('gjesten står ikke i innlegget, men går til ruta med lag, flight og tee', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const players = queryStub({ data: [{ user_id: ME }], error: null });
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)], games: [queryStub(GAME_ROW)], game_players: [players] });
      routes({ [GUEST_URL]: [200, { added: 1 }] });

      expect(await publish(withGuest())).toEqual({ ok: true, gameId: GAME_ID });

      const rows = stepArgs(players, 'insert')[0]![0] as { user_id: string }[];
      expect(rows.map((r) => r.user_id)).toEqual([ME]);
      expect(bodyFor(GUEST_URL)).toEqual({
        players: [{ user_id: GUEST, team_number: null, flight_number: null, tee: 'D' }],
      });
      // Gjestene før varslene, så ruta ser hele lista.
      expect(calledUrls().indexOf(GUEST_URL)).toBeLessThan(calledUrls().indexOf(ROSTER_URL));
    });

    // #3199: plassene avgjør semifinalene, så gjesten må ha sin egen også.
    it('Minicup: fire plasser i listas rekkefølge, gjesten medregnet, og oppsettet kan leses igjen', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const accounts = [ME, MATE, 'user-d'];
      const insert = queryStub(GAME_ROW);
      const players = queryStub({ data: accounts.map((user_id) => ({ user_id })), error: null });
      routeFrom({
        formats: [queryStub({ data: { slug: 'mini_cup' }, error: null })],
        games: [insert],
        game_players: [players],
      });
      routes({ [GUEST_URL]: [200, { added: 1 }] });
      const row = (userId: string) => ({ userId, teeGender: 'M' as const, teamNumber: null });
      expect(
        await publish(
          draft({
            gameMode: 'mini_cup',
            players: [row(ME), row(MATE), { ...row(GUEST), isGuest: true }, row('user-d')],
            setup: { miniCupPairing: '14-23', miniCupTie: 'fewest_strokes' },
          }),
        ),
      ).toEqual({ ok: true, gameId: GAME_ID });

      const saved = stepArgs(insert, 'insert')[0]![0] as { mode_config: unknown };
      const config = readMiniCupConfig(saved.mode_config);
      expect(config && [miniCupPairingOf(config), config.tie]).toEqual(['14-23', 'fewest_strokes']);
      const rows = stepArgs(players, 'insert')[0]![0] as { user_id: string; team_number: number; flight_number: number }[];
      expect(rows.map((r) => [r.user_id, r.team_number, r.flight_number])).toEqual([
        [ME, 1, 1],
        [MATE, 2, 1],
        ['user-d', 4, 1],
      ]);
      expect(bodyFor(GUEST_URL)).toEqual({
        players: [{ user_id: GUEST, team_number: 3, flight_number: 1, tee: 'M' }],
      });
    });

    // #3097 tillegg 4 (K14-1): ruta tar bare kategorien og klemmer den mot rundens
    // tee, så en gjest på en annen tee ville stått uten egen tee i basen.
    describe('gjestens egen tee (K14-1)', () => {
      const RED = 'tee-red';
      const onOwnTee = (): GameDraft =>
        draft({
          players: [
            { userId: ME, teeGender: 'M', teamNumber: null },
            { userId: GUEST, teeGender: 'D', teamNumber: null, isGuest: true, teeBoxId: RED },
          ],
        });

      it('en gjest på en annen tee får tee og kategori lagret etter ruta, før varslene', async () => {
        const { queryStub, routeFrom, stepArgs } = mocks();
        const players = queryStub({ data: [{ user_id: ME }], error: null });
        const guestTee = queryStub({ data: [{ user_id: GUEST }], error: null });
        routeFrom({
          formats: [queryStub(ACTIVE_FORMAT)],
          games: [queryStub(GAME_ROW)],
          game_players: [players, guestTee],
        });
        routes({ [GUEST_URL]: [200, { added: 1 }] });

        expect(await publish(onOwnTee())).toEqual({ ok: true, gameId: GAME_ID });

        expect(stepArgs(guestTee, 'update')).toEqual([[{ tee_box_id: RED, tee_gender: 'ladies' }]]);
        expect(stepArgs(guestTee, 'eq')).toEqual([
          ['game_id', GAME_ID],
          ['user_id', GUEST],
        ]);
        // Kontosiden skrives som før: gjesten står ikke i innlegget.
        expect((stepArgs(players, 'insert')[0]![0] as { user_id: string }[]).map((r) => r.user_id)).toEqual([ME]);
      });

      it('en gjest på rundens tee skriver ingen ekstra rad', async () => {
        const { queryStub, routeFrom } = mocks();
        // Bare innlegget: en andre spørring mot game_players ville kastet.
        routeFrom({
          formats: [queryStub(ACTIVE_FORMAT)],
          games: [queryStub(GAME_ROW)],
          game_players: [queryStub({ data: [{ user_id: ME }], error: null })],
        });
        routes({ [GUEST_URL]: [200, { added: 1 }] });
        const sameTee = withGuest({
          players: [
            { userId: ME, teeGender: 'M', teamNumber: null },
            { userId: GUEST, teeGender: 'D', teamNumber: null, isGuest: true, teeBoxId: 'tee-1' },
          ],
        });

        expect(await publish(sameTee)).toEqual({ ok: true, gameId: GAME_ID });
      });

      it.each([
        ['en feil', { data: null, error: { message: 'nektet', code: '42501' } }],
        ['0 rader uten feil', ZERO_ROWS],
      ])('gir lagringen av teen %s, rulles runden tilbake og koden er db_guests', async (_label, answer) => {
        const { queryStub, routeFrom, stepArgs } = mocks();
        const compensate = queryStub({ data: [{ id: GAME_ID }], error: null });
        routeFrom({
          formats: [queryStub(ACTIVE_FORMAT)],
          games: [queryStub(GAME_ROW), compensate],
          game_players: [queryStub({ data: [{ user_id: ME }], error: null }), queryStub(answer)],
        });
        routes({ [GUEST_URL]: [200, { added: 1 }] });
        jest.spyOn(console, 'error').mockImplementation(() => {});

        expect(await publish(onOwnTee())).toEqual({ ok: false, error: 'db_guests' });
        expect(stepArgs(compensate, 'delete')).toHaveLength(1);
        // Arrangøren får ingen varsler for en runde som ikke står.
        expect(calledUrls()).not.toContain(ROSTER_URL);
      });
    });

    it('bare gjester og ingen e-post: sperret med only_guests, og ingenting skrives', async () => {
      const { routeFrom } = mocks();
      routeFrom({});
      const onlyGuests = draft({ players: [{ userId: GUEST, teeGender: 'M', teamNumber: null, isGuest: true }] });

      expect(await publish(onlyGuests)).toEqual({ ok: false, error: 'only_guests' });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('bare gjester, men en e-post invitert: publiseres', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)], games: [queryStub(GAME_ROW)] });
      routes({ [GUEST_URL]: [200, { added: 1 }], [INVITE_URL]: [200, { status: 'sent' }] });
      const onlyGuests = draft({
        players: [{ userId: GUEST, teeGender: 'M', teamNumber: null, isGuest: true }],
        inviteEmails: ['ny@example.com'],
      });

      expect(await publish(onlyGuests)).toEqual({ ok: true, gameId: GAME_ID });
      expect(bodyFor(INVITE_URL)).toEqual({ email: 'ny@example.com' });
    });

    it('feiler gjesteradene, rulles runden tilbake og koden er db_guests', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const compensate = queryStub({ data: [{ id: GAME_ID }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW), compensate],
        game_players: [queryStub({ data: [{ user_id: ME }], error: null })],
      });
      routes({ [GUEST_URL]: [409, { error: 'game_full' }] });

      expect(await publish(withGuest())).toEqual({ ok: false, error: 'db_guests' });
      expect(stepArgs(compensate, 'delete')).toHaveLength(1);
      expect(stepArgs(compensate, 'eq')).toEqual([['id', GAME_ID]]);
      expect(calledUrls()).not.toContain(ROSTER_URL);
    });

    it('har en gjest fått konto, rulles runden tilbake og koden er not_guest', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const compensate = queryStub({ data: [{ id: GAME_ID }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW), compensate],
        game_players: [queryStub({ data: [{ user_id: ME }], error: null })],
      });
      routes({ [GUEST_URL]: [403, { error: 'not_guest' }] });

      expect(await publish(withGuest())).toEqual({ ok: false, error: 'not_guest' });
      expect(stepArgs(compensate, 'delete')).toHaveLength(1);
    });

    it('når svaret fra gjesteruta aldri kom, rulles runden tilbake og nettet får skylda', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const compensate = queryStub({ data: [{ id: GAME_ID }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW), compensate],
        game_players: [queryStub({ data: [{ user_id: ME }], error: null })],
      });
      routes({ [GUEST_URL]: 'network' });
      jest.spyOn(console, 'error').mockImplementation(() => {});

      expect(await publish(withGuest())).toEqual({ ok: false, error: 'offline' });
      expect(stepArgs(compensate, 'delete')).toHaveLength(1);
    });

    it('feiler også tilbakerullingen, sies det: orphan_game', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW), queryStub(ZERO_ROWS)],
        game_players: [queryStub({ data: [{ user_id: ME }], error: null })],
      });
      routes({ [GUEST_URL]: [500, { error: 'db_players' }] });

      expect(await publish(withGuest())).toEqual({ ok: false, error: 'orphan_game' });
    });

    it('et nytt forsøk sletter ikke gjesten et tidligere forsøk lagret, og upserter bare kontoene', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const removed = queryStub({ data: [], error: null });
      const upsert = queryStub({ data: [{ user_id: ME }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [
          queryStub({ data: null, error: { message: 'duplicate key value violates unique constraint "games_pkey"', code: '23505' } }),
          queryStub(GAME_ROW),
        ],
        game_players: [removed, upsert, queryStub({ data: [{ user_id: GUEST }], error: null })],
      });
      routes({ [GUEST_URL]: [200, { added: 1 }] });

      expect(await publish(withGuest())).toEqual({ ok: true, gameId: GAME_ID });
      expect(stepArgs(removed, 'not')).toEqual([['user_id', 'in', `(${ME},${GUEST})`]]);
      const rows = stepArgs(upsert, 'upsert')[0]![0] as { user_id: string }[];
      expect(rows.map((r) => r.user_id)).toEqual([ME]);
      expect(calledUrls()).toContain(GUEST_URL);
    });

    // Evaluatoren på #3139: ruta upserter uten `tee_box_id`, så en egen tee fra et
    // tidligere forsøk blir stående. Ved et nytt forsøk skrives derfor hver gjest,
    // også de som nå står på rundens tee (`null`).
    it('et nytt forsøk nullstiller en gjest som er flyttet tilbake til rundens tee', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const guestTee = queryStub({ data: [{ user_id: GUEST }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [
          queryStub({ data: null, error: { message: 'duplicate key value violates unique constraint "games_pkey"', code: '23505' } }),
          queryStub(GAME_ROW),
        ],
        game_players: [
          queryStub({ data: [], error: null }),
          queryStub({ data: [{ user_id: ME }], error: null }),
          guestTee,
        ],
      });
      routes({ [GUEST_URL]: [200, { added: 1 }] });

      expect(await publish(withGuest())).toEqual({ ok: true, gameId: GAME_ID });
      expect(stepArgs(guestTee, 'update')).toEqual([[{ tee_box_id: null, tee_gender: 'ladies' }]]);
    });

    it('en e-post som feiler, stopper aldri publiseringen', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)], games: [queryStub(GAME_ROW)], game_players: [queryStub(PLAYER_ROWS)] });
      routes({ [INVITE_URL]: [500, { error: 'invite_failed' }] });
      const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

      expect(await publish(draft({ inviteEmails: ['a@example.com', 'B@Example.com '] }))).toEqual({
        ok: true,
        gameId: GAME_ID,
        emailInvites: { sent: 0, refused: ['a@example.com', 'b@example.com'], unknown: [] },
      });
      // Én per adresse, normalisert som nettets liste.
      const sent = mockFetch.mock.calls
        .filter((c) => c[0] === INVITE_URL)
        .map((c) => JSON.parse(String((c[1] as RequestInit).body)).email);
      expect(sent).toEqual(['a@example.com', 'b@example.com']);
      expect(logged).toHaveBeenCalled();
      expect(calledUrls()).toContain(ROSTER_URL);
    });

    // #3199: kvitteringen sier hvilke adresser som ikke gikk ut.
    describe('adressene som ikke gikk ut', () => {
      /** Svar per adresse. En adresse som ikke står her, er sendt. */
      function invites(answers: Record<string, [number, unknown] | 'network' | 'silent'>): void {
        const { queryStub, routeFrom } = mocks();
        routeFrom({ formats: [queryStub(ACTIVE_FORMAT)], games: [queryStub(GAME_ROW)], game_players: [queryStub(PLAYER_ROWS)] });
        mockFetch.mockImplementation(async (url: string, init?: RequestInit) => {
          const email = url === INVITE_URL ? (JSON.parse(String(init?.body)).email as string) : '';
          const answer = answers[email] ?? [200, { status: 'sent' }];
          if (answer === 'silent') return new Promise(() => {});
          if (answer === 'network') throw new TypeError('Network request failed');
          return new Response(JSON.stringify(answer[1]), { status: answer[0], headers: { 'Content-Type': 'application/json' } });
        });
      }
      const inviteEmails = ['a@example.com', 'b@example.com', 'c@example.com'];

      it('et nei fra serveren er «gikk ikke ut», og de andre er ikke med', async () => {
        invites({ 'b@example.com': [500, { error: 'invite_failed' }], 'c@example.com': [429, { error: 'rate_limited' }] });
        jest.spyOn(console, 'error').mockImplementation(() => {});

        expect(await publish(draft({ inviteEmails }))).toEqual({
          ok: true,
          gameId: GAME_ID,
          emailInvites: { sent: 1, refused: ['b@example.com', 'c@example.com'], unknown: [] },
        });
      });

      it.each<[string, [number, unknown] | 'network']>([
        ['nettet falt ut underveis', 'network'],
        ['et svar som ikke kan leses', [200, { status: 'queued' }]],
        ['en feilside uten kode', [504, {}]],
      ])('%s er «vet ikke»', async (_label, answer) => {
        invites({ 'b@example.com': answer });
        jest.spyOn(console, 'error').mockImplementation(() => {});

        expect(await publish(draft({ inviteEmails }))).toEqual({
          ok: true,
          gameId: GAME_ID,
          emailInvites: { sent: 2, refused: [], unknown: ['b@example.com'] },
        });
      });

      it('én adresse uten svar skjuler ikke svarene de andre fikk', async () => {
        jest.useFakeTimers();
        try {
          invites({ 'a@example.com': 'silent', 'b@example.com': [500, { error: 'invite_failed' }] });
          jest.spyOn(console, 'error').mockImplementation(() => {});
          const { BEST_EFFORT_WAIT_MS } = require('./bestEffortCall') as typeof import('./bestEffortCall');
          const pending = publish(draft({ inviteEmails }));
          await jest.advanceTimersByTimeAsync(BEST_EFFORT_WAIT_MS);
          expect(await pending).toEqual({
            ok: true,
            gameId: GAME_ID,
            emailInvites: { sent: 1, refused: ['b@example.com'], unknown: ['a@example.com'] },
          });
        } finally {
          jest.useRealTimers();
        }
      });

      it('«Nå» og starten feiler: adressene følger med, og runden er publisert', async () => {
        invites({ 'a@example.com': [500, { error: 'invite_failed' }] });
        const byEmail = mockFetch.getMockImplementation()!;
        mockFetch.mockImplementation(async (url: string, init?: RequestInit) =>
          url.endsWith('/start') ? new Response('{"error":"start_failed"}', { status: 500 }) : byEmail(url, init),
        );
        jest.spyOn(console, 'error').mockImplementation(() => {});
        expect(await publish(draft({ teeOffNow: true, teeOffAt: null, inviteEmails }))).toEqual({
          ok: true,
          gameId: GAME_ID,
          emailInvites: { sent: 2, refused: ['a@example.com'], unknown: [] },
        });
      });

      it('en adresse med konto står på lista, og telles ikke som e-post', async () => {
        invites({ 'a@example.com': [200, { status: 'added' }], 'b@example.com': [500, { error: 'invite_failed' }] });
        jest.spyOn(console, 'error').mockImplementation(() => {});
        expect(await publish(draft({ inviteEmails }))).toEqual({
          ok: true,
          gameId: GAME_ID,
          emailInvites: { sent: 1, refused: ['b@example.com'], unknown: [] },
        });
      });

      it('gikk alle ut, er det ingenting å si', async () => {
        invites({});
        expect(await publish(draft({ inviteEmails }))).toEqual({ ok: true, gameId: GAME_ID });
      });

      it('adressene skrives aldri i loggen', async () => {
        invites({ 'a@example.com': [500, { error: 'invite_failed' }], 'b@example.com': 'network', 'c@example.com': [200, {}] });
        const logged = ['error', 'warn', 'log', 'info'].map((level) =>
          jest.spyOn(console, level as 'error').mockImplementation(() => {}),
        );
        await publish(draft({ inviteEmails }));
        const text = logged.flatMap((spy) => spy.mock.calls.flat().map((x) => (x instanceof Error ? x.stack : JSON.stringify(x)))).join(' ');
        expect(text).toContain(GAME_ID);
        expect(text).not.toContain('@example.com');
      });
    });
  });

  describe('portene foran skrivingen', () => {
    it('uten fornyet innlogging er det nettet, og databasen røres ikke', async () => {
      const { routeFrom } = mocks();
      mocks().currentDeviceUserId.mockResolvedValue(null);
      routeFrom({});

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'offline',
      });
    });

    it('sender den delte byggerens valideringskode videre', async () => {
      const { routeFrom } = mocks();
      routeFrom({});

      // Ingen spillere → `min_players_for_mode` fra den delte validatoren.
      expect(await publish(draft({ players: [] }))).toEqual({
        ok: false,
        error: 'min_players_for_mode',
      });
    });

    it('stopper et format appen ikke har skjermer for, før DB-en spørres', async () => {
      const { routeFrom } = mocks();
      routeFrom({});

      // #2753 D3 gjorde patsome til et format appen har skjermer for, så
      // assertionen trenger nå et format som fortsatt mangler dem.
      expect(
        await publish(
          draft({ gameMode: 'nines' as GameDraft['gameMode'] }),
        ),
      ).toEqual({ ok: false, error: 'unsupported_mode' });
    });

    // #1954 D2: format-sjekken står bak «Publiser» og skal bindes av ett tak.
    it('format-sjekken prøves ikke på nytt av biblioteket', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const check = queryStub({ data: null, error: null });
      routeFrom({ formats: [check] });

      await publish(draft());
      expect(stepArgs(check, 'retry')).toEqual([[false]]);
    });

    it('stopper et format admin har slått av', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ formats: [queryStub({ data: null, error: null })] });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'invalid_game_mode',
      });
    });

    // Feil ≠ fravær: «vi fikk ikke sjekket» er «prøv igjen», ikke «velg noe
    // annet». Webben slår de to sammen; midt i en opprettelse er de ulike svar.
    it('skiller en feilet format-sjekk fra et ugyldig format', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub({ data: null, error: { message: 'timeout' } })],
      });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'db_format',
      });
    });

    it('nekter en tee-off i fortiden, og skriver ingenting', async () => {
      const { queryStub, routeFrom } = mocks();
      // `games` og `game_players` er utelatt: berøres de, kaster mocken.
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)] });

      expect(
        await publish(draft({ teeOffAt: inDays(-1) })),
      ).toEqual({ ok: false, error: 'tee_off_in_past' });
    });

    it('krever et tee-off-tidspunkt', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)] });

      expect(await publish(draft({ teeOffAt: null }))).toEqual({
        ok: false,
        error: 'tee_off_required',
      });
    });

    it('nekter en LD-teller utenfor 0–2', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ formats: [queryStub(ACTIVE_FORMAT)] });

      expect(
        await publish(
          draft({
            sideTournamentEnabled: true,
            sideLdCount: 5 as GameDraft['sideLdCount'],
          }),
        ),
      ).toEqual({ ok: false, error: 'bad_side_ld_count' });
    });

    // #2441 (eierens valg B): en venn uten fullført profil stopper ikke
    // publiseringen. Sperren står ved start (`startScheduledGameCore`).
    it('publiserer med en venn som mangler profil, sperren er ved start (#2441)', async () => {
      const { queryStub, routeFrom, stepArgs, supabase } = mocks();
      // Svarte noen på profil-RPC-en, ville den sagt at vennen venter.
      supabase.rpc.mockResolvedValue({ data: [{ id: MATE }], error: null });
      const gameInsert = queryStub(GAME_ROW);
      const playersInsert = queryStub(PLAYER_ROWS);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [playersInsert],
      });

      expect(await publish(draft())).toEqual({
        ok: true,
        gameId: GAME_ID,
      });
      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row.status).toBe('scheduled');
      const players = stepArgs(playersInsert, 'insert')[0]![0] as Array<{
        user_id: string;
      }>;
      expect(players.map((p) => p.user_id)).toContain(MATE);
      expect(supabase.rpc).not.toHaveBeenCalled();
    });
  });

  describe('skrivefeil', () => {
    // #667/#704 i ren form: PostgREST svarer `error == null` på en INSERT som
    // traff 0 rader. Uten `expectAffected` ville dette blitt meldt som suksess.
    it('melder 0-rads-inserten som feil, ikke som suksess', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(ZERO_ROWS)],
      });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'no_rows',
      });
    });

    it('gir RLS-avvisningen sin egen kode', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(RLS_ERROR)],
      });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'rls_denied',
      });
    });

    it('gir «prøv igjen» på en vanlig DB-feil', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub({ data: null, error: { message: 'timeout' } })],
      });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'db_game',
      });
    });

    // #3019: vakttriggerne i 0259 svarer med koden i meldingen. Skjermen skal få
    // koden, aldri Postgres-teksten.
    it.each(['blocked_word', 'text_too_long'] as const)('gir vaktkoden «%s» sin egen kode', async (code) => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub({ data: null, error: { message: code, code: 'P0001' } })],
      });

      expect(await publish(draft())).toEqual({ ok: false, error: code });
    });
  });

  describe('kompenserende sletting (#737)', () => {
    it('sletter games-raden når spiller-inserten feiler', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const compensate = queryStub({ data: [{ id: GAME_ID }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW), compensate],
        game_players: [queryStub({ data: null, error: { message: 'nei' } })],
      });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'db_players',
      });

      // Slettingen SKJEDDE, og den traff nøyaktig den nye raden.
      expect(stepArgs(compensate, 'delete')).toHaveLength(1);
      expect(stepArgs(compensate, 'eq')).toEqual([['id', GAME_ID]]);
      // …og den er selv trap-2-sikret.
      expect(stepArgs(compensate, 'select')).toEqual([['id']]);
    });

    it('kompenserer også når 0115-triggeren avviser en spiller', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const compensate = queryStub({ data: [{ id: GAME_ID }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW), compensate],
        game_players: [queryStub(RLS_ERROR)],
      });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'rls_denied',
      });
      expect(stepArgs(compensate, 'delete')).toHaveLength(1);
    });

    // Den ærlige raden: feiler slettingen også, KAN games-raden stå igjen.
    // Et «prøv igjen» her ville laget runde nummer to ved siden av den tomme.
    it('sier fra når kompensasjonen selv feiler', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [
          queryStub(GAME_ROW),
          queryStub({ data: null, error: { message: 'også nede' } }),
        ],
        game_players: [queryStub({ data: null, error: { message: 'nei' } })],
      });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'orphan_game',
      });
    });

    it('sier fra når slettingen traff 0 rader', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(GAME_ROW), queryStub(ZERO_ROWS)],
        game_players: [queryStub({ data: null, error: { message: 'nei' } })],
      });

      expect(await publish(draft())).toEqual({
        ok: false,
        error: 'orphan_game',
      });
    });
  });

  // #1954 D2: et kall kan nå tidstaket ETTER at serveren lagret. Da sier appen
  // «sjekk nettet», arrangøren trykker igjen, og uten en fast id ble det runde
  // nummer to. Id-en lages derfor én gang i veiviseren og sendes med hvert
  // forsøk: et nytt forsøk treffer den samme raden.
  describe('nytt forsøk etter tidsavbrudd (#1954 D2)', () => {
    const OWN_ID = '6f1c2a4e-8b3d-4c5e-9f70-112233445566';
    const TIMEOUT = { data: null, error: { message: 'TypeError: Network request failed (timeout)', code: '' } };
    const DUPLICATE = (constraint: string) => ({
      data: null,
      error: { message: `duplicate key value violates unique constraint "${constraint}"`, code: '23505' },
    });

    it('sender id-en veiviseren laget, i stedet for å la databasen velge', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gameInsert = queryStub({ data: [{ id: OWN_ID }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [gameInsert],
        game_players: [queryStub(PLAYER_ROWS)],
      });

      expect(await createGame().publishGame(draft(), OWN_ID)).toEqual({ ok: true, gameId: OWN_ID });
      const row = stepArgs(gameInsert, 'insert')[0]![0] as Record<string, unknown>;
      expect(row.id).toBe(OWN_ID);
    });

    it('lager ikke runde nummer to når første forsøk faktisk lagret runden', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      // Forsøk 1: runden lagres, men svaret når aldri fram. Nettet, ikke serveren.
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(TIMEOUT)],
      });
      expect(await createGame().publishGame(draft(), OWN_ID)).toEqual({ ok: false, error: 'offline' });

      // Forsøk 2, samme id: raden finnes alt. Den bringes à jour, og spillerne
      // skrives inn.
      const update = queryStub({ data: [{ id: OWN_ID }], error: null });
      const players = queryStub(PLAYER_ROWS);
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(DUPLICATE('games_pkey')), update],
        game_players: [queryStub({ data: [], error: null }), players],
      });
      expect(await createGame().publishGame(draft(), OWN_ID)).toEqual({ ok: true, gameId: OWN_ID });
      expect(stepArgs(update, 'update')).toHaveLength(1);
      const rows = stepArgs(players, 'upsert')[0]![0] as { game_id: string }[];
      expect(rows.every((r) => r.game_id === OWN_ID)).toBe(true);
    });

    // Gjennomgangen av #2622: arrangøren kan rette utkastet før neste trykk.
    // Runden og spillerne skal da bli det utkastet viser nå, ikke det første
    // forsøket sendte.
    it('et nytt forsøk etter at utkastet er endret, gir runden og spillerne fra det nye utkastet', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const NEW_MATE = 'user-new';
      const edited = draft({
        name: 'Fredagsrunden',
        players: [
          { userId: ME, teeGender: 'M', teamNumber: null },
          { userId: NEW_MATE, teeGender: 'M', teamNumber: null },
        ],
      });
      const update = queryStub({ data: [{ id: OWN_ID }], error: null });
      const removeOld = queryStub({ data: [{ user_id: MATE }], error: null });
      const upsert = queryStub({ data: [{ user_id: ME }, { user_id: NEW_MATE }], error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(DUPLICATE('games_pkey')), update],
        game_players: [removeOld, upsert],
      });

      expect(await createGame().publishGame(edited, OWN_ID)).toEqual({ ok: true, gameId: OWN_ID });

      // Runden: bare egen, planlagt rad, med det nye navnet.
      expect((stepArgs(update, 'update')[0]![0] as Record<string, unknown>).name).toBe('Fredagsrunden');
      expect(stepArgs(update, 'eq')).toEqual([
        ['id', OWN_ID],
        ['created_by', ME],
        ['status', 'scheduled'],
      ]);
      // Spillerne: den som ble tatt ut, slettes; de i utkastet skrives inn.
      expect(stepArgs(removeOld, 'delete')).toHaveLength(1);
      expect(stepArgs(removeOld, 'not')).toEqual([['user_id', 'in', `(${ME},${NEW_MATE})`]]);
      const [rows, options] = stepArgs(upsert, 'upsert')[0]! as [{ user_id: string }[], { onConflict: string }];
      expect(rows.map((r) => r.user_id)).toEqual([ME, NEW_MATE]);
      expect(options).toMatchObject({ onConflict: 'game_id,user_id' });
    });

    // Kontrollrunden på #2622: runden fra første forsøk kan ha startet før neste
    // trykk. Da treffer oppdateringen 0 rader, og «Spillet ble ikke lagret»
    // ville kommet igjen og igjen. Egen kode; ikke suksess, for utkastet kan
    // være endret.
    it('et nytt forsøk når runden alt har startet, sier det', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [
          queryStub(DUPLICATE('games_pkey')),
          queryStub(ZERO_ROWS),
          queryStub({ data: { status: 'active' }, error: null }),
        ],
      });

      expect(await createGame().publishGame(draft(), OWN_ID)).toEqual({ ok: false, error: 'already_started' });
    });

    it('oppslaget bak trykket prøves ikke på nytt av biblioteket', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const lookup = queryStub({ data: { status: 'active' }, error: null });
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(DUPLICATE('games_pkey')), queryStub(ZERO_ROWS), lookup],
      });

      await createGame().publishGame(draft(), OWN_ID);
      expect(stepArgs(lookup, 'retry')).toEqual([[false]]);
    });

    it.each([
      ['runden står fortsatt som planlagt', { data: { status: 'scheduled' }, error: null }],
      ['oppslaget feiler', { data: null, error: { message: 'nektet', code: '42501' } }],
    ] as const)('0 rader og %s: «ble ikke lagret», ikke «har startet»', async (_case, reply) => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(DUPLICATE('games_pkey')), queryStub(ZERO_ROWS), queryStub(reply)],
      });

      expect(await createGame().publishGame(draft(), OWN_ID)).toEqual({ ok: false, error: 'no_rows' });
    });

    it('en 23505 på en annen regel enn primærnøkkelen er fortsatt en feil', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub(DUPLICATE('games_short_id_unique'))],
      });

      expect(await createGame().publishGame(draft(), OWN_ID)).toEqual({ ok: false, error: 'db_game' });
    });

    // Gjennomgangen av #2622: et tidsavbrudd er nettet, og skjermen skal si det.
    it('en nettfeil på spillerne gir nett-linja, ikke «Klarte ikke å lagre spillerne»', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        formats: [queryStub(ACTIVE_FORMAT)],
        games: [queryStub({ data: [{ id: OWN_ID }], error: null }), queryStub({ data: [{ id: OWN_ID }], error: null })],
        game_players: [queryStub(TIMEOUT)],
      });

      expect(await createGame().publishGame(draft(), OWN_ID)).toEqual({ ok: false, error: 'offline' });
    });
  });

  describe('newGameId', () => {
    it('lager en gyldig uuid v4, ny hver gang', () => {
      const { newGameId } = createGame();
      const a = newGameId();
      expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(newGameId()).not.toBe(a);
    });
  });
});

describe('fetchRosterCandidates', () => {
  useFreshModules();

  // #1919 del B: kilden er `public.roster_candidates` (0181), ikke lenger en rå
  // `users`-spørring under RLS. Gjeste- og slettet-filtrene flyttet med inn i
  // funksjonen, så de assertene bor nå i pgTAP-suiten
  // (`supabase/tests/roster_candidates_rpc_test.sql`) — der de kan bevises mot
  // ekte RLS-roller i stedet for mot en stubbet spørring.
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'u-1',
    name: 'Kari',
    nickname: null,
    hcp_index: '12.4',
    gender: 'D',
    level: 'normal',
    profile_completed_at: '2026-01-01T00:00:00Z',
    ...over,
  });

  it('mapper til camelCase og tallfester handicapet', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [row()], error: null });

    expect(await createGame().fetchRosterCandidates()).toEqual([
      {
        id: 'u-1',
        name: 'Kari',
        nickname: null,
        hcpIndex: 12.4,
        gender: 'D',
        level: 'normal',
        pending: false,
      },
    ]);
  });

  it('sender ingen spill-id fra veiviseren — der finnes ingen runde ennå', async () => {
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });

    await createGame().fetchRosterCandidates();

    expect(mocks().supabase.rpc).toHaveBeenCalledWith('roster_candidates', {
      p_game_id: undefined,
    });
  });

  it('sender runden videre når den finnes — det er klubb-grenen', async () => {
    // Funksjonen slår den kun opp for en runde du selv har opprettet; appen
    // avgjør ingenting om klubben selv.
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });

    await createGame().fetchRosterCandidates('game-42');

    expect(mocks().supabase.rpc).toHaveBeenCalledWith('roster_candidates', {
      p_game_id: 'game-42',
    });
  });

  it('sender ALDRI en bruker-id — kalleren er auth.uid() server-side', async () => {
    // Dette er hele sikkerhetsargumentet for at funksjonen kan være SECURITY
    // DEFINER: finnes det ingen id å sende, finnes det ingen id å bytte ut.
    mocks().supabase.rpc.mockResolvedValue({ data: [], error: null });

    await createGame().fetchRosterCandidates('game-42');

    const args = mocks().supabase.rpc.mock.calls[0]![1] as Record<string, unknown>;
    expect(Object.keys(args)).toEqual(['p_game_id']);
  });

  it('markerer en uferdig profil', async () => {
    mocks().supabase.rpc.mockResolvedValue({
      data: [row({ profile_completed_at: null })],
      error: null,
    });

    expect((await createGame().fetchRosterCandidates())[0]!.pending).toBe(true);
  });

  it('kaster ved feilet henting — tom liste er et annet svar', async () => {
    mocks().supabase.rpc.mockResolvedValue({
      data: null,
      error: { message: 'nede' },
    });

    await expect(createGame().fetchRosterCandidates()).rejects.toThrow('nede');
  });
});

describe('fetchCourses', () => {
  useFreshModules();

  const tee = (over: Record<string, unknown> = {}) => ({
    id: 'tee-1',
    name: 'Gul',
    archived_at: null,
    slope_mens: 120,
    course_rating_mens: 70,
    par_total_mens: 72,
    slope_ladies: 118,
    course_rating_ladies: 72,
    par_total_ladies: null,
    slope_juniors: null,
    course_rating_juniors: null,
    par_total_juniors: null,
    ...over,
  });

  it('utleder hvilke tee-kjønn teen har rating for', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      courses: [
        queryStub({
          data: [{ id: 'c-1', name: 'Losby', nine_holes: false, tee_boxes: [tee({ color: 'yellow' })] }],
          error: null,
        }),
      ],
    });

    expect(await createGame().fetchCourses()).toEqual([
      {
        id: 'c-1',
        name: 'Losby',
        nineHoles: false,
        tees: [
          {
            id: 'tee-1',
            name: 'Gul',
            // #3097 PR 4: fargen på prikken på «Hvor og når?».
            color: 'yellow',
            hasMens: true,
            // Par mangler → banehandicapet kan ikke regnes ut for dame.
            hasLadies: false,
            hasJuniors: false,
            // #3097 PR 5: de ni tallene til kategoriarket, uten radens andre felt.
            ratings: {
              slope_mens: 120,
              course_rating_mens: 70,
              par_total_mens: 72,
              slope_ladies: 118,
              course_rating_ladies: 72,
              par_total_ladies: null,
              slope_juniors: null,
              course_rating_juniors: null,
              par_total_juniors: null,
            },
          },
        ],
      },
    ]);
  });

  // `courses` har ingen arkiv-kolonne; kun teene kan arkiveres, og filteret
  // må derfor gjøres på den nøstede raden — som på web.
  it('filtrerer bort arkiverte teer, men beholder banen', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      courses: [
        queryStub({
          data: [
            {
              id: 'c-1',
              name: 'Losby',
              tee_boxes: [
                tee({ id: 'gammel', archived_at: '2026-01-01T00:00:00Z' }),
                tee({ id: 'ny', name: 'Blå' }),
              ],
            },
          ],
          error: null,
        }),
      ],
    });

    const [course] = await createGame().fetchCourses();
    expect(course!.tees.map((t) => t.id)).toEqual(['ny']);
  });

  it('takler en bane uten teer', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({
      courses: [
        queryStub({ data: [{ id: 'c-1', name: 'Losby', tee_boxes: null }], error: null }),
      ],
    });

    expect((await createGame().fetchCourses())[0]!.tees).toEqual([]);
  });

  it('kaster ved feilet henting', async () => {
    const { queryStub, routeFrom } = mocks();
    routeFrom({ courses: [queryStub({ data: null, error: { message: 'nede' } })] });

    await expect(createGame().fetchCourses()).rejects.toThrow('nede');
  });
});

