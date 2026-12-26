// Native N6c (#1856): avslutt-flyten fra appen.
//
// Suiten har to tyngdepunkt.
//
// 1. **Gatene.** Regelen selv bor i `lib/games/finishGate.ts` og er testet der
//    (#2222); webbens `endGameCore` leser den samme. Testene her beviser at
//    `finishRound` spør den og oversetter svaret til appens feilkoder, én test
//    per gren. Peer-gaten har sin egen test for at `allowMissing` IKKE slakker
//    den; det er regelen det er lettest å miste i en refaktorering.
// 2. **Skriverekkefølgen.** Frafall → kåring → status-flipp. Snus de to siste,
//    kan et spill bli `finished` uten kåring, og #1850-seksjonen viser en tom
//    sideturnering som ser ferdig ut. `supabase.from`-kallrekkefølgen er den
//    eneste kvitteringen på at rekkefølgen holder.
//
// Reglene selv — hvilke formater som støtter frafall, hva et frafall gjør med
// tavla — er testet i `lib/` og i `rosterActions.test.ts`. De asserteres ikke om
// igjen her.
//
// #2215: en vellykket flipp tømmer web-cachen. Riggen er `useWebRoute()` med et
// 200-svar som standard, så refresh-kallet går stille igjennom i testene som
// ikke handler om det.
/* eslint-disable @typescript-eslint/no-require-imports -- modulene hentes per test, etter jest.resetModules() (se harness.ts) */
import {
  BASE_URL,
  GAME_ID,
  mockFetch,
  mockNetwork,
  respondWith,
  useWebRoute,
} from '../test/webRouteHarness';

jest.mock('../supabase', () => require('../test/supabaseMock'));

// Nett-bryteren bor i riggen og MÅ importeres statisk (se webRouteHarness.ts).
jest.mock('./syncTriggers', () => ({
  isDeviceOnline: () => mockNetwork.online,
}));

// Pakker den delte kartleggeren så «ett hjem»-testen kan se at appen kaller den; resten er som før.
// Fabrikken kjører på nytt etter hver jest.resetModules(), så testen henter spionen etter at
// endGame er lastet (`sharedReports()`).
jest.mock('../../../../lib/games/sideClaimReports', () => {
  const actual = jest.requireActual('../../../../lib/games/sideClaimReports');
  return { ...actual, toSideClaimReports: jest.fn(actual.toSideClaimReports) };
});

const GAME = GAME_ID;
const REFRESH_URL = `${BASE_URL}/api/games/${GAME}/refresh`;
const ME = 'user-me';
const MATE = 'user-mate';
const OTHER = 'user-other';
const SUBMITTED = '2026-09-01T10:00:00.000Z';

type Mocks = typeof import('../test/supabaseMock');
type EndGame = typeof import('./endGame');

function mocks(): Mocks {
  return require('../test/supabaseMock') as Mocks;
}

function endGame(): EndGame {
  return require('./endGame') as EndGame;
}

function sharedReports(): typeof import('../../../../lib/games/sideClaimReports') {
  return require('../../../../lib/games/sideClaimReports');
}

/** Spillets gate-rad, slik `loadFinishGate` leser den. */
function gameRow(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      status: 'active',
      game_mode: 'stableford',
      require_peer_approval: false,
      tournament_id: null,
      source_game_id: null,
      ...overrides,
    },
    error: null,
  };
}

/** Gate-raden `withdrawPlayer` (rosterActions) leser før sitt eget skriv. */
const WD_GATE = {
  data: { status: 'active', game_mode: 'stableford', mode_config: null },
  error: null,
};

/** Én roster-rad. Default: levert, ikke godkjent, ikke trukket. */
function playerRow(userId: string, overrides: Record<string, unknown> = {}) {
  return {
    user_id: userId,
    submitted_at: SUBMITTED,
    approved_at: null,
    withdrawn_at: null,
    ...overrides,
  };
}

function roster(...rows: Record<string, unknown>[]) {
  return { data: rows, error: null };
}

const ONE_ROW = { data: [{ id: GAME }], error: null };
const ZERO_ROWS = { data: [], error: null };

/** Filtrene som ble kjedet på, som «metode(arg, arg)»-strenger. */
function filtersOf(stub: ReturnType<Mocks['queryStub']>): string[] {
  return stub.steps
    .filter(
      (s) =>
        s.method !== 'update' &&
        s.method !== 'upsert' &&
        s.method !== 'insert' &&
        s.method !== 'select' &&
        s.method !== 'returns' &&
        s.method !== 'maybeSingle',
    )
    // `String(null)` og ikke `join` direkte: join gjør null til tom streng, og
    // da ville et manglende null-filter sett identisk ut med et som står der.
    .map((s) => `${s.method}(${s.args.map((a) => String(a)).join(',')})`);
}

/** Tabellene `supabase.from(...)` ble kalt med, i rekkefølge. */
function tablesTouched(): string[] {
  return mocks().supabase.from.mock.calls.map((call) => call[0] as string);
}

describe('finishRound', () => {
  useWebRoute();

  beforeEach(() => {
    mocks().currentDeviceUserId.mockResolvedValue(ME);
    respondWith(200, {});
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Forutsetninger
  // ───────────────────────────────────────────────────────────────────────────

  describe('forutsetninger', () => {
    it('uten fornyet innlogging er det nettet, og databasen røres ikke', async () => {
      const { supabase, currentDeviceUserId } = mocks();
      currentDeviceUserId.mockResolvedValue(null);

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: false,
        reason: 'offline',
      });
      expect(supabase.from).not.toHaveBeenCalled();
    });

    it('nekter uten nett — avslutningen går aldri i sync-køen', async () => {
      mockNetwork.online = false;
      const { supabase } = mocks();

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: false,
        reason: 'offline',
      });
      expect(supabase.from).not.toHaveBeenCalled();
    });

    // #1954 D2: en lesing som når tidstaket, er nettet. Før ga den 'db', og
    // skjermen sa «Noe gikk galt mot serveren».
    it('en nettfeil gir nett-linja, ikke den generelle serverfeilen', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub({ data: null, error: { message: 'TypeError: Network request failed (timeout)', code: '' } })],
      });
      jest.spyOn(console, 'error').mockImplementation(() => {});

      expect(await endGame().finishRound(GAME)).toMatchObject({
        ok: false,
        reason: 'offline',
      });
    });

    it('svarer not-found når spillet ikke er synlig', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ games: [queryStub({ data: null, error: null })] });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: false,
        reason: 'not-found',
      });
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Gatene: status-sjekken, og `finishGate` (lib/games/finishGate.ts)
  // ───────────────────────────────────────────────────────────────────────────

  describe('gater', () => {
    it('avviser en cup-kamp uten å skrive noe — den avsluttes fra nettsiden', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ games: [queryStub(gameRow({ tournament_id: 'cup-7' }))] });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: false,
        reason: 'cup-game',
      });
      // Ett oppslag, null skriv: porten står før alt annet.
      expect(tablesTouched()).toEqual(['games']);
    });

    // #3174: cupen kan være slettet, men matchen leser fortsatt runden.
    it.each(['active', 'finished'])('avviser en match som leser en runde (%s), uten å skrive', async (status) => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ games: [queryStub(gameRow({ status, source_game_id: 'round-1' }))] });

      expect(await endGame().finishRound(GAME)).toEqual({ ok: false, reason: 'match-on-round' });
      expect(tablesTouched()).toEqual(['games']);
    });

    // #1954 D2: postgrest prøver en GET med nettfeil tre ganger til (1 + 2 + 4
    // s). Bak en knapp ville det gjort et tidsavbrudd til et minutt.
    it('lesingene bak knappen prøves ikke på nytt av biblioteket', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const gate = queryStub(gameRow({ status: 'scheduled' }));
      routeFrom({ games: [gate] });

      await endGame().finishRound(GAME);
      expect(stepArgs(gate, 'retry')).toEqual([[false]]);
    });

    it('avviser et spill som ikke er aktivt (samme sjekk som endGameCore)', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ games: [queryStub(gameRow({ status: 'scheduled' }))] });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: false,
        reason: 'not-active',
      });
      expect(tablesTouched()).toEqual(['games']);
    });

    it('avviser et spill uten spillere (finishGate: no_players)', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow())],
        game_players: [queryStub(roster())],
      });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: false,
        reason: 'no-players',
      });
    });

    it('blokkerer på manglende leveringer, og navngir hvem (finishGate: not_all_submitted)', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow())],
        game_players: [
          queryStub(
            roster(
              playerRow(ME),
              playerRow(MATE, { submitted_at: null }),
              playerRow(OTHER, { submitted_at: null }),
            ),
          ),
        ],
      });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: false,
        reason: 'not-all-submitted',
        blockedUserIds: [MATE, OTHER],
      });
    });

    it('slipper manglende leveringer forbi med allowMissing («avslutt likevel»)', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow()), queryStub(ONE_ROW)],
        game_players: [
          queryStub(roster(playerRow(ME), playerRow(MATE, { submitted_at: null }))),
        ],
      });

      expect(
        await endGame().finishRound(GAME, { allowMissing: true }),
      ).toEqual({ ok: true, alreadyFinished: false });
    });

    it('lar trukne spillere stå — de blokkerer hverken levering eller godkjenning', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [
          queryStub(gameRow({ require_peer_approval: true })),
          queryStub(ONE_ROW),
        ],
        game_players: [
          queryStub(
            roster(
              playerRow(ME, { approved_at: SUBMITTED }),
              playerRow(MATE, {
                submitted_at: null,
                approved_at: null,
                withdrawn_at: SUBMITTED,
              }),
            ),
          ),
        ],
      });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: true,
        alreadyFinished: false,
      });
    });

    it('blokkerer på manglende godkjenning, og navngir hvem (finishGate: not_all_approved)', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow({ require_peer_approval: true }))],
        game_players: [
          queryStub(
            roster(playerRow(ME, { approved_at: SUBMITTED }), playerRow(MATE)),
          ),
        ],
      });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: false,
        reason: 'not-all-approved',
        blockedUserIds: [MATE],
      });
    });

    it('lar ALDRI allowMissing slakke peer-gaten', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow({ require_peer_approval: true }))],
        game_players: [
          queryStub(
            roster(
              // Levert, ikke godkjent. Ingen «avslutt likevel» kommer forbi denne.
              playerRow(MATE),
              // Ikke levert i det hele tatt — DEN slipper allowMissing forbi.
              playerRow(OTHER, { submitted_at: null }),
            ),
          ),
        ],
      });

      expect(
        await endGame().finishRound(GAME, { allowMissing: true }),
      ).toEqual({
        ok: false,
        reason: 'not-all-approved',
        blockedUserIds: [MATE],
      });
    });

    it('stopper en godkjenning uten levering — vakten er eksplisitt, ikke strukturell', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow({ require_peer_approval: true }))],
        game_players: [
          queryStub(
            // Kombinasjonen er uoppnåelig i dag (`reopenScorecard` nuller begge
            // feltene i samme UPDATE). Den er med fordi webbens invariant holdes
            // av dataformen alene: nuller en fremtidig sti bare `submitted_at`,
            // ville `continue`-en sluppet raden stille gjennom.
            roster(playerRow(MATE, { submitted_at: null, approved_at: SUBMITTED })),
          ),
        ],
      });

      expect(
        await endGame().finishRound(GAME, { allowMissing: true }),
      ).toEqual({
        ok: false,
        reason: 'not-all-approved',
        blockedUserIds: [MATE],
      });
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // Skrivingene
  // ───────────────────────────────────────────────────────────────────────────

  describe('skriverekkefølge', () => {
    it('skriver frafall, så kåring, så status-flipp', async () => {
      const { queryStub, routeFrom } = mocks();
      const wdUpdate = queryStub({ data: [{ user_id: MATE }], error: null });
      const winners = queryStub({ data: [{ position: 1 }], error: null });
      const flip = queryStub(ONE_ROW);
      routeFrom({
        games: [queryStub(gameRow()), queryStub(WD_GATE), flip],
        game_players: [
          // Rosteret slik det står rett før frafallet skrives: makkeren mangler
          // fortsatt kort, så avkryssingen er fortsatt gyldig.
          queryStub(roster(playerRow(ME), playerRow(MATE, { submitted_at: null }))),
          wdUpdate,
          queryStub(
            roster(playerRow(ME), playerRow(MATE, { withdrawn_at: SUBMITTED })),
          ),
        ],
        game_side_winners: [winners],
      });

      expect(
        await endGame().finishRound(GAME, {
          allowMissing: true,
          withdrawUserIds: [MATE],
          sideWinners: [
            { category: 'longest_drive', position: 1, winner_user_id: ME },
          ],
        }),
      ).toEqual({ ok: true, alreadyFinished: false });

      expect(tablesTouched()).toEqual([
        // 1. porten
        'games',
        // 2. rosteret leses FØR frafallet skrives — vakten mot at en spiller
        //    som rakk å levere blir trukket likevel
        'game_players',
        // 3–4. frafallet (rosterActions leser spillet før sitt eget skriv)
        'games',
        'game_players',
        // 5. rosteret leses ETTER frafallet, ellers blokkerer den trukne fortsatt
        'game_players',
        // 6. kåringen FØR flippen — en feil her etterlater spillet `active`
        'game_side_winners',
        // 7. flippen
        'games',
      ]);
    });

    it('flipper ikke når kåringen feilet — spillet står igjen aktivt for retry', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow())],
        game_players: [queryStub(roster(playerRow(ME)))],
        game_side_winners: [
          queryStub({ data: null, error: { message: 'boom' } }),
        ],
      });

      expect(
        await endGame().finishRound(GAME, {
          sideWinners: [
            { category: 'closest_to_pin', position: 1, winner_user_id: null },
          ],
        }),
      ).toEqual({ ok: false, reason: 'db-winners', message: 'boom' });
      // Ingen andre `games`-runde: flippen ble aldri forsøkt.
      expect(tablesTouched()).toEqual(['games', 'game_players', 'game_side_winners']);
    });

    it('melder rls-denied når Postgres avviser kåringen', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow())],
        game_players: [queryStub(roster(playerRow(ME)))],
        game_side_winners: [
          queryStub({
            data: null,
            error: { message: 'insufficient_privilege', code: '42501' },
          }),
        ],
      });

      const result = await endGame().finishRound(GAME, {
        sideWinners: [
          { category: 'longest_drive', position: 1, winner_user_id: ME },
        ],
      });
      expect(result).toMatchObject({ ok: false, reason: 'rls-denied' });
    });

    it('melder winner-withdrawn når databasen nekter en trukket vinner (#2284)', async () => {
      // Vakta fra migrasjon 0193: vinneren trakk seg mens skjermen sto åpen.
      // Ingenting lagres, og flippen forsøkes aldri — runden står aktiv.
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow())],
        game_players: [queryStub(roster(playerRow(ME), playerRow(MATE)))],
        game_side_winners: [
          queryStub({
            data: null,
            error: { message: 'side_winner_not_active', code: 'P0001' },
          }),
        ],
      });

      const result = await endGame().finishRound(GAME, {
        sideWinners: [
          { category: 'longest_drive', position: 1, winner_user_id: MATE },
        ],
      });
      expect(result).toEqual({ ok: false, reason: 'winner-withdrawn' });
      expect(tablesTouched()).toEqual(['games', 'game_players', 'game_side_winners']);
    });
  });

  describe('kåringen', () => {
    it('sender én rad per slot, med null for «Ingen kvalifiserte»', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const winners = queryStub({
        data: [{ position: 1 }, { position: 2 }, { position: 1 }],
        error: null,
      });
      routeFrom({
        games: [queryStub(gameRow()), queryStub(ONE_ROW)],
        game_players: [queryStub(roster(playerRow(ME)))],
        game_side_winners: [winners],
      });

      await endGame().finishRound(GAME, {
        sideWinners: [
          { category: 'longest_drive', position: 1, winner_user_id: ME },
          // Samme spiller på en annen SLOT — `position` er hull, ikke plassering.
          { category: 'longest_drive', position: 2, winner_user_id: ME },
          { category: 'closest_to_pin', position: 1, winner_user_id: null },
        ],
      });

      const [rows, options] = stepArgs(winners, 'upsert')[0]!;
      expect(rows).toEqual([
        {
          game_id: GAME,
          category: 'longest_drive',
          position: 1,
          winner_user_id: ME,
        },
        {
          game_id: GAME,
          category: 'longest_drive',
          position: 2,
          winner_user_id: ME,
        },
        {
          game_id: GAME,
          category: 'closest_to_pin',
          position: 1,
          // «Ingen kvalifiserte» er et VALG som skal persisteres, ikke en
          // manglende verdi som kan utelates.
          winner_user_id: null,
        },
      ]);
      // PK-en er arbiteren — uten den ville en retry duplisert i stedet for å
      // overskrive.
      expect(options).toEqual({ onConflict: 'game_id,category,position' });
      // Uten `.select()` finnes det ikke noe radantall å sjekke (trap 2).
      expect(stepArgs(winners, 'select')).toEqual([['position']]);
    });

    it('hopper over kåringen helt når runden ikke har sideturnering', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow()), queryStub(ONE_ROW)],
        game_players: [queryStub(roster(playerRow(ME)))],
        // Ingen `game_side_winners` rigget: en runde mot tabellen ville kastet.
      });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: true,
        alreadyFinished: false,
      });
    });
  });

  describe('status-flippen', () => {
    it('skriver finished + ended_at bak en optimistisk lås', async () => {
      const { queryStub, routeFrom, stepArgs } = mocks();
      const flip = queryStub(ONE_ROW);
      routeFrom({
        games: [queryStub(gameRow()), flip],
        game_players: [queryStub(roster(playerRow(ME)))],
      });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: true,
        alreadyFinished: false,
      });

      const patch = stepArgs(flip, 'update')[0]![0] as Record<string, unknown>;
      expect(patch.status).toBe('finished');
      expect(typeof patch.ended_at).toBe('string');
      expect(filtersOf(flip)).toEqual([
        `eq(id,${GAME})`,
        // Låsen webben ikke har: uten den skriver et dobbelttrykk et nytt
        // avslutningstidspunkt oppå det gamle.
        'eq(status,active)',
      ]);
      expect(stepArgs(flip, 'select')).toEqual([['id']]);
    });

    it('leser tapt lås som idempotent suksess når spillet alt er avsluttet', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [
          queryStub(gameRow()),
          queryStub(ZERO_ROWS),
          queryStub({ data: { status: 'finished' }, error: null }),
        ],
        game_players: [queryStub(roster(playerRow(ME)))],
      });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: true,
        alreadyFinished: true,
      });
    });

    // #1954 D2: første trykk kan ha avsluttet runden selv om svaret nådde
    // tidstaket. Et nytt trykk skal da si at runden er avsluttet, ikke «ikke i
    // gang lenger», og ingenting skal skrives på nytt.
    it('et nytt trykk etter at runden alt er avsluttet, er suksess uten nye skriv', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ games: [queryStub(gameRow({ status: 'finished' }))] });

      expect(await endGame().finishRound(GAME, { withdrawUserIds: [MATE] })).toEqual({
        ok: true,
        alreadyFinished: true,
      });
      expect(tablesTouched()).toEqual(['games']);
    });

    it('leser 0 rader som avslag når spillet IKKE er avsluttet', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [
          queryStub(gameRow()),
          queryStub(ZERO_ROWS),
          // Fortsatt aktivt: skrivingen ble nektet, ikke utført av noen andre.
          queryStub({ data: { status: 'active' }, error: null }),
        ],
        game_players: [queryStub(roster(playerRow(ME)))],
      });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: false,
        reason: 'no-rows',
      });
    });
  });

  describe('web-cachen (#2215)', () => {
    it('tømmer web-cachen etter en vellykket flipp', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow()), queryStub(ONE_ROW)],
        game_players: [queryStub(roster(playerRow(ME)))],
      });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: true,
        alreadyFinished: false,
      });
      expect(mockFetch).toHaveBeenCalledWith(
        REFRESH_URL,
        expect.objectContaining({ method: 'POST' }),
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('tømmer også når noen andre rakk flippen — nettsiden kan fortsatt vise runden som aktiv', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [
          queryStub(gameRow()),
          queryStub(ZERO_ROWS),
          queryStub({ data: { status: 'finished' }, error: null }),
        ],
        game_players: [queryStub(roster(playerRow(ME)))],
      });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: true,
        alreadyFinished: true,
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('tømmer aldri når flippen ble nektet', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [
          queryStub(gameRow()),
          queryStub(ZERO_ROWS),
          queryStub({ data: { status: 'active' }, error: null }),
        ],
        game_players: [queryStub(roster(playerRow(ME)))],
      });

      expect(await endGame().finishRound(GAME)).toMatchObject({ ok: false });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('tømmer aldri når en gate stoppet avslutningen', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({ games: [queryStub(gameRow({ status: 'scheduled' }))] });

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: false,
        reason: 'not-active',
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('en feilende refresh endrer ikke resultatet — runden ER avsluttet', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow()), queryStub(ONE_ROW)],
        game_players: [queryStub(roster(playerRow(ME)))],
      });
      respondWith(500, { error: 'refresh_failed' });
      const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

      expect(await endGame().finishRound(GAME)).toEqual({
        ok: true,
        alreadyFinished: false,
      });
      expect(logged).toHaveBeenCalled();
    });
  });

  describe('frafall', () => {
    it('avviser frafall i et format som ikke støtter det', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        // Texas scramble: delt lag-kort, så et frafall har ingen scoring-effekt
        // og `supportsWithdrawal` sier nei.
        games: [queryStub(gameRow({ game_mode: 'texas_scramble' }))],
      });

      expect(
        await endGame().finishRound(GAME, { withdrawUserIds: [MATE] }),
      ).toEqual({
        ok: false,
        reason: 'withdrawal-unsupported',
        blockedUserIds: [MATE],
      });
      expect(tablesTouched()).toEqual(['games']);
    });

    it('avviser frafall på et rundekort med lagball (#3174)', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [
          queryStub(
            gameRow({
              game_mode: 'solo_strokeplay',
              mode_config: {
                kind: 'solo_strokeplay',
                team_size: 1,
                team_ball: [{ from: 1, to: 9, format: 'greensome_matchplay' }],
              },
            }),
          ),
        ],
      });

      expect(
        await endGame().finishRound(GAME, { withdrawUserIds: [MATE] }),
      ).toEqual({
        ok: false,
        reason: 'withdrawal-unsupported',
        blockedUserIds: [MATE],
      });
      expect(tablesTouched()).toEqual(['games']);
    });

    it('trekker INGEN når en avkrysset spiller rakk å levere i mellomtiden', async () => {
      // Kappløpet eieren fant på tapp-testen: arrangøren ser «ikke levert»,
      // huker av, og spilleren leverer på sin egen telefon før avslutt-trykket.
      // Uten vakten hadde makkeren mistet runden sin, stille — `withdrawPlayer`
      // treffer raden sin og svarer OK.
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow())],
        game_players: [
          queryStub(
            roster(
              playerRow(ME),
              // Kortet kom inn etter at skjermen ble tegnet.
              playerRow(MATE),
              playerRow(OTHER, { submitted_at: null }),
            ),
          ),
        ],
      });

      expect(
        await endGame().finishRound(GAME, {
          allowMissing: true,
          withdrawUserIds: [MATE, OTHER],
        }),
      ).toEqual({
        ok: false,
        reason: 'withdraw-after-submit',
        blockedUserIds: [MATE],
      });

      // Alle-eller-ingen: heller ikke OTHER — som fortsatt mangler kort — blir
      // trukket. To oppslag, null skriv. (Et uplanlagt kall mot `game_players`
      // ville dessuten kastet i `routeFrom`.)
      expect(tablesTouched()).toEqual(['games', 'game_players']);
    });

    it('stopper med withdraw-after-submit når kortet lander ETTER for-lesingen (#1896)', async () => {
      // Restvinduet for-lesingen ikke kan lukke: kortet kommer inn mellom
      // roster-lesingen og selve skrivet. Filteret på UPDATE-en gjør skrivet
      // til et 0-rads-treff, og oppfølgings-SELECT-et navngir grunnen.
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow()), queryStub(WD_GATE)],
        game_players: [
          queryStub(roster(playerRow(MATE, { submitted_at: null }))),
          queryStub(ZERO_ROWS),
          queryStub({
            data: { withdrawn_at: null, submitted_at: SUBMITTED },
            error: null,
          }),
        ],
      });

      expect(
        await endGame().finishRound(GAME, {
          allowMissing: true,
          withdrawUserIds: [MATE],
        }),
      ).toEqual({
        ok: false,
        reason: 'withdraw-after-submit',
        blockedUserIds: [MATE],
      });

      // De to `games`-oppslagene er gate-LESINGER (`loadFinishGate` og
      // `refuseUnlessWithdrawable`). Poenget er det som IKKE står her:
      // status-flippens `games`-UPDATE kommer aldri.
      expect(tablesTouched()).toEqual([
        'games',
        'game_players',
        'games',
        'game_players',
        'game_players',
      ]);
    });

    it('melder DELVIS utfall når kortet lander etter at de første alt er trukket (#1896)', async () => {
      // To avkryssede. MATE trekkes (1 rad). OTHER leverer i vinduet mellom
      // for-lesingen og sitt eget skriv: 0 rader, og oppfølgings-SELECT-et
      // viser kortet. Da er MATE trukket og OTHER ikke — og det MÅ ha en annen
      // kode enn «ingen ble trukket».
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow()), queryStub(WD_GATE), queryStub(WD_GATE)],
        game_players: [
          queryStub(
            roster(
              playerRow(MATE, { submitted_at: null }),
              playerRow(OTHER, { submitted_at: null }),
            ),
          ),
          queryStub(ONE_ROW),
          queryStub(ZERO_ROWS),
          queryStub({
            data: { withdrawn_at: null, submitted_at: SUBMITTED },
            error: null,
          }),
        ],
      });

      expect(
        await endGame().finishRound(GAME, {
          allowMissing: true,
          withdrawUserIds: [MATE, OTHER],
        }),
      ).toEqual({
        ok: false,
        reason: 'withdraw-after-submit-partial',
        blockedUserIds: [OTHER],
      });

      // for-lesing, MATE (gate + skriv), OTHER (gate + skriv + oppfølging) —
      // og ingen status-flipp.
      expect(tablesTouched()).toEqual([
        'games',
        'game_players',
        'games',
        'game_players',
        'games',
        'game_players',
        'game_players',
      ]);
    });

    it('stopper med db-withdraw når et frafalls-skriv feiler', async () => {
      const { queryStub, routeFrom } = mocks();
      routeFrom({
        games: [queryStub(gameRow()), queryStub(WD_GATE)],
        game_players: [
          queryStub(roster(playerRow(MATE, { submitted_at: null }))),
          queryStub({ data: null, error: { message: 'boom' } }),
        ],
      });

      expect(
        await endGame().finishRound(GAME, {
          allowMissing: true,
          withdrawUserIds: [MATE],
        }),
      ).toEqual({
        ok: false,
        reason: 'db-withdraw',
        blockedUserIds: [MATE],
        message: 'boom',
      });
    });
  });
});

describe('#2283: fetchSideClaimsForFinish', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it('leser rpc-en og gir navnet rått videre, så kåringsarket kan skille like fornavn', async () => {
    const { supabase } = mocks();
    const returns = jest.fn().mockResolvedValue({
      data: [
        {
          category: 'closest_to_pin',
          hole_number: 7,
          flight_number: 2,
          winner_user_id: 'kristian',
          winner_name: 'Kristian Holm',
          winner_nickname: null,
          distance_m: '1.8',
        },
        {
          category: 'longest_drive',
          hole_number: 9,
          flight_number: 1,
          winner_user_id: null,
          winner_name: null,
          winner_nickname: null,
          distance_m: null,
        },
      ],
      error: null,
    });
    supabase.rpc.mockReturnValue({ returns });
    await expect(endGame().fetchSideClaimsForFinish(GAME)).resolves.toEqual([
      {
        category: 'closest_to_pin',
        holeNumber: 7,
        flightNumber: 2,
        winnerUserId: 'kristian',
        winner: { name: 'Kristian Holm', nickname: null },
        distanceM: 1.8,
      },
      {
        category: 'longest_drive',
        holeNumber: 9,
        flightNumber: 1,
        winnerUserId: null,
        winner: null,
        distanceM: null,
      },
    ]);
    expect(supabase.rpc).toHaveBeenCalledWith('side_claims_for_finish', { p_game_id: GAME });
  });

  it('kartlegger radene med den delte regelen fra lib/games, den nettets avslutt-side leser', async () => {
    const { supabase } = mocks();
    const rows = [
      {
        category: 'closest_to_pin',
        hole_number: 7,
        flight_number: 2,
        winner_user_id: 'kristian',
        winner_name: 'Kristian Holm',
        winner_nickname: 'Kris',
        distance_m: '1.8',
      },
      // Kategorien filtreres bort av den delte regelen, ikke av appen.
      {
        category: 'gir',
        hole_number: 7,
        flight_number: 2,
        winner_user_id: null,
        winner_name: null,
        winner_nickname: null,
        distance_m: null,
      },
    ];
    supabase.rpc.mockReturnValue({ returns: jest.fn().mockResolvedValue({ data: rows, error: null }) });
    const fromApp = await endGame().fetchSideClaimsForFinish(GAME);
    const shared = jest.mocked(sharedReports().toSideClaimReports);
    expect(shared).toHaveBeenCalledTimes(1);
    expect(shared).toHaveBeenCalledWith(rows, expect.any(Function));
    // Samme liste, ikke en kopi: appen legger ikke noe til etterpå.
    expect(fromApp).toBe(shared.mock.results[0].value);
    // Det eneste appen eier er hvor navnet kommer fra: rpc-ens egne kolonner.
    const winnerName = shared.mock.calls[0][1];
    expect(winnerName('kristian', rows[0] as never)).toEqual({ name: 'Kristian Holm', nickname: 'Kris' });
  });

  it('kaster ved feil, så boksen sier fra i stedet for å vise ingenting', async () => {
    const { supabase } = mocks();
    supabase.rpc.mockReturnValue({
      returns: jest.fn().mockResolvedValue({ data: null, error: { message: 'bare arrangøren' } }),
    });
    await expect(endGame().fetchSideClaimsForFinish(GAME)).rejects.toThrow('fetchSideClaimsForFinish');
  });
});
