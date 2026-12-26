import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildSupabaseMock as buildQueueMock, type QueryResult } from '@/tests/serverActionMocks';
import { startScheduledGame } from './startScheduledGame';
import { readStartBlock } from './startScheduledGameCore';
import type { GameMode } from '@/lib/scoring/modes/types';
import { rawCourseHandicap, roundHalfUp } from '@/lib/scoring/courseHandicap';
import type { TeeBoxRatings } from './teeRating';

/**
 * #2207: the profile gate is the `incomplete_profile_ids` RPC, not a users
 * read in the FIFO queue. Every roster in this file has finished profiles
 * (the RPC answers []) unless a test passes its own answer.
 */
function buildSupabaseMock(
  queue: QueryResult[],
  rpcResults: Record<string, unknown> = {},
  opts?: Parameters<typeof buildQueueMock>[2],
) {
  return buildQueueMock(queue, { incomplete_profile_ids: [], ...rpcResults }, opts);
}

/**
 * `notify()` mocket ut for hele filen (#1055 — auto-reject av ventende
 * påmeldingsforespørsler ved spillstart). De fleste eksisterende tester bryr
 * seg ikke om notify-fan-out — de bare trenger at kallet ikke kaster. Testene
 * i «auto-reject pending signups» -describe-en asserter faktisk på mocken.
 */
const notifyMock = vi.fn<
  (...args: unknown[]) => Promise<{ shouldAlsoSendMail: boolean }>
>(async () => ({ shouldAlsoSendMail: false }));
vi.mock('@/lib/notifications/notify', () => ({
  notify: (...args: unknown[]) => notifyMock(...args),
}));

// #3174: the rule has its own test (`formerGuests.test.ts`).
const releaseFormerGuests = vi.fn<(gameId: string) => Promise<void>>(async () => {});
vi.mock('@/lib/games/formerGuests', () => ({
  releaseFormerGuests: (gameId: string) => releaseFormerGuests(gameId),
}));

beforeEach(() => {
  notifyMock.mockClear();
  releaseFormerGuests.mockReset().mockResolvedValue(undefined);
});

/**
 * Unit-tester for startScheduledGame (#544 — incomplete_sides-vakt,
 * #502 — started-flagg, #1055 — auto-reject av ventende påmeldinger).
 *
 * Fokus: verifiser at alle 6 matchplay-modi blokkeres med `incomplete_sides`
 * når sidene er ufullstendige, og at komplette sider passerer til vanlig
 * tee-box-sjekk. Eksisterende reasons (no_players, pending_players osv.)
 * er ikke re-testet her — de er dekket i integrerende tester per call-site.
 *
 * #502: `started` skiller calleren som vant status-flippen (skal fan-oute
 * game_started-varsler) fra no-op-tapere i kappløp (cron vs. E1 vs. admin).
 *
 * #1055: når denne calleren vinner flippen (started: true), avslår
 * startScheduledGame automatisk alle fortsatt-pending
 * game_registration_requests for spillet og fyrer ett
 * registration_expired-varsel per søker. #3192: ingen lesing først. En
 * `{ok: true, started: true}`-test kan ha ett kø-innslag på slutten, UPDATE-en
 * av de ventende (tom kø = ingen rader), og ett til når en kaptein utløper.
 */

// Gyldige tee-box-rader (alle tre ratingssett). Brukes i success-path der
// vi ikke vil at tee-mangling skal skjule incomplete_sides-logikken.
// Degenerasjonen (slope 113, CR = par → CH = hcp-indeks) er BEVISST beholdt
// der fiksturen brukes: guard-testene asserter ikke CH, og greensome-tallene
// er håndutledet fra nettopp nøytraliteten (#1628). Skal en test gjøre
// CH-aritmetikken synlig, bruk REAL_TEE under (#1691).
/**
 * Kø-svar for et skriv som traff sin ene rad.
 *
 * #1871: rotasjonsslot, course_handicap-frysen og mode_config-overstyringen
 * kjeder nå `.select()` og går gjennom `expectOne`, så `{ data: null }` betyr
 * «0 rader» — altså et typet avslag, ikke en vellykket start. Fikstur-svaret
 * må derfor si hvilken rad som ble truffet. Innholdet leses ikke, kun antallet.
 */
const WROTE_ROW = { data: [{ id: 'row' }], error: null };

/** Rotation-slot writes (`game_players.update({team_number})`) the mock saw. */
function teamNumberWrites(supabase: unknown) {
  return (
    supabase as { __fromCalls: Array<{ method: string; args: unknown[] }> }
  ).__fromCalls.filter(
    (c) =>
      c.method === 'update' &&
      typeof c.args[0] === 'object' &&
      c.args[0] !== null &&
      'team_number' in (c.args[0] as Record<string, unknown>),
  );
}

/**
 * Status-flippene (`games.update({status})`) mock-en faktisk så. #1871-testene
 * bruker den til å vise at et filtrert skriv gir et typet avslag og IKKE en
 * startet runde — å sjekke returverdien alene ville ikke skilt de to.
 */
function statusFlipWrites(supabase: unknown) {
  return (
    supabase as {
      __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
    }
  ).__fromCalls.filter(
    (c) =>
      c.table === 'games' &&
      c.method === 'update' &&
      typeof c.args[0] === 'object' &&
      c.args[0] !== null &&
      'status' in (c.args[0] as Record<string, unknown>),
  );
}

const VALID_TEE = {
  slope_mens: 113,
  course_rating_mens: 72.0,
  par_total_mens: 72,
  slope_ladies: 113,
  course_rating_ladies: 72.0,
  par_total_ladies: 72,
  slope_juniors: 113,
  course_rating_juniors: 72.0,
  par_total_juniors: 72,
};

// Ikke-degenerert tee (#1691): slope ≠ 113 OG CR ≠ par gjør begge WHS-leddene
// synlige i asserten, og kjønns-settene er distinkte så feil rating-sett også
// ville gitt feil tall (mens: CH 14 ved HI 10, ladies: 16, juniors: 12).
const REAL_TEE = {
  slope_mens: 135,
  course_rating_mens: 74.5,
  par_total_mens: 72,
  slope_ladies: 129,
  course_rating_ladies: 76.1,
  par_total_ladies: 72,
  slope_juniors: 121,
  course_rating_juniors: 71.8,
  par_total_juniors: 71,
};

// Bruker-rad med fullstendig profil og lav hcp
const PLAYER = (userId: string, team_number: number | null = 1) => ({
  user_id: userId,
  tee_gender: 'mens' as const,
  team_number,
  withdrawn_at: null,
  users: { hcp_index: 10 },
});

function makeGameRow(
  game_mode: GameMode,
  team_size: number,
  withTee = true,
) {
  return {
    id: 'game-id',
    status: 'scheduled',
    hcp_allowance_pct: 100,
    tee_box_id: 'tee-id',
    game_mode,
    mode_config: { kind: game_mode, team_size, teams_count: 2 },
    tee_boxes: withTee ? VALID_TEE : null,
  };
}

// ─── error vs. absence on the game lookup (#1445) ─────────────────────────────

/**
 * The game fetch used to answer 'not_found' for a failed query as well as for a
 * genuinely missing row. That mattered beyond the wording: the cron sweep
 * classifies reasons, and 'not_found' is not retried the way a db_* reason is,
 * so a transient blip could park a perfectly startable game. 'db_game' was
 * already in the union (the status-flip returns it) — the lookup now uses it too.
 */
describe('startScheduledGame — feil vs. fravær på game-oppslaget (#1445)', () => {
  it('DB-feil på game-oppslaget → db_game (ikke not_found)', async () => {
    const supabase = buildSupabaseMock([
      {
        data: null,
        error: { message: 'AbortError: This operation was aborted', code: '' },
      },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'db_game' });
  });

  it('ekte 0-rad (maybeSingle: data null, error null) beholder not_found', async () => {
    // strictSingle låser #1445-byttet: rulles kilden tilbake til .single(),
    // blir 0-raden PGRST116 → reason 'db_game' → denne testen rødner.
    const supabase = buildSupabaseMock([{ data: null, error: null }], {}, {
      strictSingle: true,
    });

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'not_found' });
  });
});

// ─── incomplete_sides guard ───────────────────────────────────────────────────

describe('startScheduledGame — incomplete_sides guard', () => {
  it.each<[GameMode, number]>([
    ['singles_matchplay', 1],
    ['fourball_matchplay', 2],
    ['foursomes_matchplay', 2],
    ['greensome_matchplay', 2],
    ['chapman_matchplay', 2],
    ['gruesome_matchplay', 2],
  ])(
    '%s: side 2 mangler spiller → incomplete_sides',
    async (mode, teamSize) => {
      // Roster: side 1 full, side 2 tom
      const rosterRows = Array.from({ length: teamSize }, (_, i) =>
        PLAYER(`user-${i}`, 1),
      );

      const supabase = buildSupabaseMock([
        // 1) game row
        { data: makeGameRow(mode, teamSize), error: null },
        // 2) game_players (roster)
        { data: rosterRows, error: null },
      ]);

      const result = await startScheduledGame(supabase as never, 'game-id');
      expect(result).toEqual({ ok: false, reason: 'incomplete_sides' });
    },
  );

  it.each<[GameMode, number]>([
    ['singles_matchplay', 1],
    ['fourball_matchplay', 2],
    ['foursomes_matchplay', 2],
    ['greensome_matchplay', 2],
    ['chapman_matchplay', 2],
    ['gruesome_matchplay', 2],
  ])(
    '%s: spiller med null team_number blokkerer → incomplete_sides',
    async (mode, teamSize) => {
      // Roster: side 1 full, ett null-team (sign-up uten side)
      const rosterRows = [
        ...Array.from({ length: teamSize }, (_, i) => PLAYER(`user-${i}`, 1)),
        PLAYER('null-player', null), // mangler side
        ...Array.from({ length: teamSize }, (_, i) =>
          PLAYER(`user-side2-${i}`, 2),
        ),
      ];

      const supabase = buildSupabaseMock([
        { data: makeGameRow(mode, teamSize), error: null },
        { data: rosterRows, error: null },
      ]);

      const result = await startScheduledGame(supabase as never, 'game-id');
      expect(result).toEqual({ ok: false, reason: 'incomplete_sides' });
    },
  );

  it.each<[GameMode, number]>([
    ['singles_matchplay', 1],
    ['fourball_matchplay', 2],
    ['foursomes_matchplay', 2],
    ['greensome_matchplay', 2],
    ['chapman_matchplay', 2],
    ['gruesome_matchplay', 2],
  ])(
    '%s: trukkede spillere teller ikke — side ufullstendig → incomplete_sides',
    async (mode, teamSize) => {
      // Roster: side 1 full, side 2 har én trukket og ikke nok aktive
      const rosterRows = [
        ...Array.from({ length: teamSize }, (_, i) => PLAYER(`user-${i}`, 1)),
        // side 2: alle trukket
        { ...PLAYER('withdrawn-1', 2), withdrawn_at: '2026-01-01T00:00:00Z' },
      ];

      const supabase = buildSupabaseMock([
        { data: makeGameRow(mode, teamSize), error: null },
        { data: rosterRows, error: null },
      ]);

      const result = await startScheduledGame(supabase as never, 'game-id');
      expect(result).toEqual({ ok: false, reason: 'incomplete_sides' });
    },
  );

  it('singles_matchplay komplett (1v1) → fortsetter til pending_players-sjekk', async () => {
    // Roster: 1 aktiv per side, begge med fullstendig profil
    const rosterRows = [PLAYER('user-1', 1), PLAYER('user-2', 2)];

    // Supabase-kall etter incomplete_sides-sjekken (profil-porten er en RPC,
    // #2207 — begge fullstendige):
    //   3+4) course_handicap updates
    //   5) status flip
    const supabase = buildSupabaseMock([
      // 1) game row
      { data: makeGameRow('singles_matchplay', 1), error: null },
      // 2) game_players
      { data: rosterRows, error: null },
      // 3) course_handicap update user-1
      WROTE_ROW,
      // 4) course_handicap update user-2
      WROTE_ROW,
      // 5) status flip — vant raden (1 rad tilbake fra .select('id'))
      { data: [{ id: 'game-id' }], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
  });

  it('non-matchplay mode (stableford) ignorerer side-guard', async () => {
    // For stableford med team_number=null ignoreres vakta, så spillet
    // kan starte uten side-tilordning.
    const rosterRows = [
      {
        user_id: 'user-1',
        tee_gender: 'mens',
        team_number: null,
        withdrawn_at: null,
        users: { hcp_index: 10 },
      },
    ];

    const supabase = buildSupabaseMock([
      // 1) game row — stableford
      {
        data: {
          id: 'game-id',
          status: 'scheduled',
          hcp_allowance_pct: 100,
          tee_box_id: 'tee-id',
          game_mode: 'stableford',
          mode_config: { kind: 'stableford', team_size: 1 },
          tee_boxes: REAL_TEE,
        },
        error: null,
      },
      // 2) game_players
      { data: rosterRows, error: null },
      // 4) course_handicap update
      WROTE_ROW,
      // 5) status flip — vant raden
      { data: [{ id: 'game-id' }], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });

    // #1678: starten fryser course_handicap — assert det eksakte tallet, ikke
    // bare at kallet gikk gjennom. WHS med REAL_TEE (#1691: slope_mens 135 /
    // CR 74,5 / par 72, hcp_index 10, allowance 100 %):
    //   raw = 10 × 135/113 + (74,5 − 72) = 11,9469… + 2,5 = 14,4469… → 14.
    // 14 skiller alle feilmodusene fra hverandre: 13 = slope-leddet droppet,
    // 12 = CR-leddet droppet, 10 = hcp-indeksen rett gjennom (den gamle
    // degenererte fiksturen kunne ikke se forskjell på dem). NaN-vernet står
    // også: tee_gender utenfor `TeeGender` gir undefined slope/par → NaN →
    // asserten faller, mens `ok: true` over ville stått grønt.
    const chUpdate = (
      supabase as unknown as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls.find(
      (c) => c.table === 'game_players' && c.method === 'update',
    );
    expect(chUpdate?.args[0]).toEqual({
      course_handicap: 14,
      full_course_handicap: 14,
      // #2997: the unrounded value next to the two integers.
      raw_course_handicap: 10 * (135 / 113) + (74.5 - 72),
    });
  });
});

// ─── started-flagg (#502) ─────────────────────────────────────────────────────

describe('startScheduledGame — profil-porten (#2207)', () => {
  it('uferdig profil → pending_players med id-ene, uten users-lesing og uten skriving', async () => {
    const rosterRows = [PLAYER('user-1', 1), PLAYER('user-2', 2)];
    const supabase = buildSupabaseMock(
      [
        { data: makeGameRow('singles_matchplay', 1), error: null },
        { data: rosterRows, error: null },
      ],
      { incomplete_profile_ids: [{ id: 'user-2' }] },
    );

    const result = await startScheduledGame(supabase as never, 'game-id');

    expect(result).toEqual({ ok: false, reason: 'pending_players', pendingUserIds: ['user-2'] });
    expect(supabase.__rpcCalls).toContainEqual({
      name: 'incomplete_profile_ids',
      params: { p_user_ids: ['user-1', 'user-2'] },
    });
    expect(supabase.__fromCalls.some((c) => c.table === 'users')).toBe(false);
    expect(statusFlipWrites(supabase)).toEqual([]);
  });

  // #2441: a game can be published with a pending friend, so a friend who
  // withdrew before finishing the profile must not hold the round forever.
  it('trukket spiller uten profil stopper ikke starten: sperren spør bare om de aktive', async () => {
    const SOLO = {
      ...makeGameRow('stableford', 1),
      mode_config: { kind: 'stableford', team_size: 1 },
    };
    const rosterRows = [
      { ...PLAYER('user-1', null) },
      { ...PLAYER('gone-pending', null), withdrawn_at: '2026-10-01T10:00:00Z' },
    ];
    const supabase = buildSupabaseMock([
      { data: SOLO, error: null },
      { data: rosterRows, error: null },
      WROTE_ROW, // course_handicap user-1
      WROTE_ROW, // course_handicap gone-pending
      { data: [], error: null }, // status flip: another caller won
    ]);
    // The RPC answers like the real one: the pending ids among those passed.
    const asked: string[][] = [];
    (supabase.rpc as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (name: string, params?: { p_user_ids?: string[] }) => {
        if (name !== 'incomplete_profile_ids') return Promise.resolve({ data: null, error: null });
        const ids = params?.p_user_ids ?? [];
        asked.push(ids);
        return Promise.resolve({
          data: ids.filter((id) => id === 'gone-pending').map((id) => ({ id })),
          error: null,
        });
      },
    );

    const result = await startScheduledGame(supabase as never, 'game-id');

    expect(asked).toEqual([['user-1']]);
    expect(result).toEqual({ ok: true, started: false });
  });

  it('feil fra profil-porten → db_players, ingen start', async () => {
    const rosterRows = [PLAYER('user-1', 1), PLAYER('user-2', 2)];
    const supabase = buildSupabaseMock(
      [
        { data: makeGameRow('singles_matchplay', 1), error: null },
        { data: rosterRows, error: null },
      ],
      {},
      { rpcErrors: { incomplete_profile_ids: { message: 'boom' } } },
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await startScheduledGame(supabase as never, 'game-id');

    expect(result).toEqual({ ok: false, reason: 'db_players' });
    expect(statusFlipWrites(supabase)).toEqual([]);
  });
});

describe('startScheduledGame — started-flagg', () => {
  const SOLO_GAME = {
    id: 'game-id',
    status: 'scheduled',
    hcp_allowance_pct: 100,
    tee_box_id: 'tee-id',
    game_mode: 'stableford',
    mode_config: { kind: 'stableford', team_size: 1 },
    tee_boxes: VALID_TEE,
  };
  const SOLO_ROSTER = [
    {
      user_id: 'user-1',
      tee_gender: 'mens',
      team_number: null,
      withdrawn_at: null,
      users: { hcp_index: 10 },
    },
  ];

  it('konkurrent tapte flippen (0 rader fra optimistisk lås) → started: false', async () => {
    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      // course_handicap update
      WROTE_ROW,
      // status flip — en annen caller vant; .eq('status','scheduled') matchet 0 rader
      { data: [], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });

  it('spill allerede aktivt ved lesing → ok uten started', async () => {
    const supabase = buildSupabaseMock([
      { data: { ...SOLO_GAME, status: 'active' }, error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });

  // #1871: en policy kan filtrere course_handicap-frysen ned til null rader,
  // og PostgREST svarer `error == null` på det. Før gikk kjernen rett videre
  // og flippet status — runden startet med ufrosne banehandicap, uten et spor.
  it('0 rader fra course_handicap-frysen → db_players, ingen flip', async () => {
    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      // course_handicap-skrivet traff null rader — ingen feil, ingenting skjedd
      { data: [], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'db_players' });
    expect(statusFlipWrites(supabase)).toHaveLength(0);
  });
});

// ─── auto-reject pending signup requests (#1055) ─────────────────────────────

describe('startScheduledGame — auto-reject pending signup requests (#1055)', () => {
  /** The filters of each update of the requests, in order. */
  function rejectFilters(all: Array<{ table: string; method: string; args: unknown[] }>) {
    return all.flatMap((c, i) => {
      if (c.table !== 'game_registration_requests' || c.method !== 'update') return [];
      const rest = all.slice(i + 1);
      const end = rest.findIndex((f) => !['in', 'eq', 'not'].includes(f.method));
      return [rest.slice(0, end).map((f) => f.args)];
    });
  }

  const SOLO_GAME = {
    id: 'game-id',
    name: 'Lørdagsrunden',
    status: 'scheduled',
    hcp_allowance_pct: 100,
    tee_box_id: 'tee-id',
    game_mode: 'stableford',
    mode_config: { kind: 'stableford', team_size: 1 },
    tee_boxes: VALID_TEE,
  };
  const SOLO_ROSTER = [
    {
      user_id: 'user-1',
      tee_gender: 'mens',
      team_number: null,
      withdrawn_at: null,
      users: { hcp_index: 10 },
    },
  ];

  it('vinneren av flippen avslår ventende forespørsler og varsler hver søker', async () => {
    const expired = [
      { id: 'req-1', user_id: 'applicant-1', is_team_captain: false },
      { id: 'req-2', user_id: 'applicant-2', is_team_captain: false },
    ];

    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      // course_handicap update
      WROTE_ROW,
      // status flip — denne calleren vant
      { data: [{ id: 'game-id' }], error: null },
      // #1055: UPDATE → rejected
      { data: expired, error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });

    // UPDATE-kallet mot game_registration_requests skal sette status: 'rejected'.
    const fromCalls = (
      supabase as unknown as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls;
    const rejectUpdate = fromCalls.find(
      (c) => c.table === 'game_registration_requests' && c.method === 'update',
    );
    // #3192: ingen har avgjort en forespørsel som utløper, heller ikke søkeren.
    expect(rejectUpdate?.args[0]).toMatchObject({ status: 'rejected', decided_by_user_id: null });
    expect(rejectFilters(fromCalls)).toEqual([[['game_id', 'game-id'], ['status', 'pending']]]);

    expect(notifyMock).toHaveBeenCalledTimes(2);
    expect(notifyMock).toHaveBeenCalledWith({
      userId: 'applicant-1',
      kind: 'registration_expired',
      payload: { game_id: 'game-id', game_name: 'Lørdagsrunden' },
    });
    expect(notifyMock).toHaveBeenCalledWith({
      userId: 'applicant-2',
      kind: 'registration_expired',
      payload: { game_id: 'game-id', game_name: 'Lørdagsrunden' },
    });
  });

  it('a guest who has got an account is an ordinary player before the requests are closed (#3174)', async () => {
    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null },
      { data: [], error: null },
    ]);
    const closed = () =>
      (supabase as unknown as { __fromCalls: Array<{ table: string; method: string }> }).__fromCalls.filter(
        (c) => c.table === 'game_registration_requests' && c.method === 'update',
      ).length;
    let closedBefore = -1;
    releaseFormerGuests.mockImplementation(async () => {
      closedBefore = closed();
    });
    expect(await startScheduledGame(supabase as never, 'game-id')).toEqual({ ok: true, started: true });
    expect(releaseFormerGuests.mock.calls).toEqual([['game-id']]);
    expect(closedBefore).toBe(0);
    expect(closed()).toBe(1);
  });

  it('150 søkere avslås: høyst 20 varsler om gangen, og alle får sitt', async () => {
    const requests = Array.from({ length: 150 }, (_, i) => ({ id: `req-${i}`, user_id: `applicant-${i}` }));
    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null },
      { data: requests, error: null },
    ]);
    let inFlight = 0;
    let most = 0;
    notifyMock.mockImplementation(async () => {
      most = Math.max(most, ++inFlight);
      await Promise.resolve();
      inFlight -= 1;
      return { shouldAlsoSendMail: false };
    });

    await startScheduledGame(supabase as never, 'game-id');

    expect(most).toBe(20);
    expect(notifyMock).toHaveBeenCalledTimes(150);
  });

  // The organiser put the captain on the roster by hand, and nobody answered the
  // request. It closes with the start, the teammate without a seat hears about
  // it, and the captain is in the round and hears nothing.
  it('#3192: a waiting player with a seat is not told, but their team without seats is', async () => {
    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null },
      { data: [{ id: 'cap-req', user_id: 'user-1', is_team_captain: true }], error: null },
      { data: [{ id: 'mate-req', user_id: 'mate-1' }], error: null },
    ]);
    expect(await startScheduledGame(supabase as never, 'game-id')).toEqual({ ok: true, started: true });
    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'mate-1', kind: 'registration_expired' }),
    );
  });

  // #1867/#3192: null rader er et lovlig svar. Ingen ventet, eller arrangøren
  // avgjorde den siste rett før. Ingen varsles, og ingenting logges som feil.
  it('0 rader fra auto-avslaget → ingen notify, ingen feil i loggen, starten står', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    errorSpy.mockClear();
    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null },
      { data: [], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    const { __fromCalls } = supabase as unknown as {
      __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
    };
    expect(rejectFilters(__fromCalls)).toHaveLength(1);
  });

  it('auto-avslaget feiler → logget, ingen notify, starten står', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null },
      { data: null, error: { message: 'boom' } },
    ]);
    expect(await startScheduledGame(supabase as never, 'game-id')).toEqual({ ok: true, started: true });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(
      '[startScheduledGame] pending signup requests not updated',
      expect.objectContaining({ gameId: 'game-id' }),
    );
  });

  // #2061: a teammate who said yes before the organiser approved the captain
  // waits off the roster with an approved row. When the round starts with the
  // captain still pending, the team expires — the teammate with it.
  it('medspiller som har godtatt et lag med ventende kaptein avslås og varsles også', async () => {
    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null },
      {
        data: [
          { id: 'cap-req', user_id: 'captain-1', is_team_captain: true },
          { id: 'solo-req', user_id: 'solo-1', is_team_captain: false },
        ],
        error: null,
      },
      { data: [{ id: 'mate-req', user_id: 'mate-1' }], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });

    const fromCalls = (
      supabase as unknown as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls;
    // #3192: the write itself picks the teammates, by the captains who expired
    // here. So a yes given a moment ago goes with the team, a team the organiser
    // approved is left alone, and a teammate on the roster keeps their place.
    expect(rejectFilters(fromCalls)).toEqual([
      [['game_id', 'game-id'], ['status', 'pending']],
      [
        ['game_id', 'game-id'],
        ['team_request_id', ['cap-req']],
        ['status', ['pending', 'approved']],
        ['user_id', 'in', '(user-1)'],
      ],
    ]);
    // A teammate's own yes is not left as the one who decided the rejection.
    for (const c of fromCalls.filter((c) => c.table === 'game_registration_requests' && c.method === 'update')) {
      expect(c.args[0]).toMatchObject({ status: 'rejected', decided_by_user_id: null });
    }

    expect(notifyMock).toHaveBeenCalledTimes(3);
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'mate-1', kind: 'registration_expired' }),
    );
    expect(notifyMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'captain-1', kind: 'registration_expired' }),
    );
  });

  it('medspillerne kan ikke skrives → de som ble avslått, varsles likevel', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null },
      { data: [{ id: 'cap-req', user_id: 'captain-1', is_team_captain: true }], error: null },
      { data: null, error: { message: 'AbortError' } },
    ]);
    expect(await startScheduledGame(supabase as never, 'game-id')).toEqual({ ok: true, started: true });
    expect(notifyMock.mock.calls.map((c) => (c[0] as { userId: string }).userId)).toEqual(['captain-1']);
  });

  it('taper av flippen (started: false) → ingen auto-reject, ingen notify', async () => {
    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      WROTE_ROW,
      // status flip — en annen caller vant (0 rader)
      { data: [], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
    expect(notifyMock).not.toHaveBeenCalled();

    const fromCalls = (
      supabase as unknown as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls;
    expect(
      fromCalls.some((c) => c.table === 'game_registration_requests'),
    ).toBe(false);
  });

  it('notify-feil for én søker stopper ikke resten, og starten forblir ok', async () => {
    const expired = [
      { id: 'req-1', user_id: 'applicant-1', is_team_captain: false },
      { id: 'req-2', user_id: 'applicant-2', is_team_captain: false },
    ];

    const supabase = buildSupabaseMock([
      { data: SOLO_GAME, error: null },
      { data: SOLO_ROSTER, error: null },
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null },
      { data: expired, error: null },
    ]);

    notifyMock.mockRejectedValueOnce(new Error('insert failed'));

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
    expect(notifyMock).toHaveBeenCalledTimes(2);
  });
});

// ─── unassigned_flights guard (#543) ─────────────────────────────────────────

function makeGameRow2(game_mode: GameMode) {
  return {
    id: 'game-id',
    status: 'scheduled',
    hcp_allowance_pct: 100,
    tee_box_id: 'tee-id',
    game_mode,
    mode_config: { kind: game_mode },
    tee_boxes: VALID_TEE,
  };
}

function soloPlayer(userId: string, flightNumber: number | null) {
  return {
    user_id: userId,
    tee_gender: 'mens' as const,
    team_number: null,
    flight_number: flightNumber,
    withdrawn_at: null,
    users: { hcp_index: 10 },
  };
}

describe('startScheduledGame — unassigned_flights guard (#543)', () => {
  it('>4 flightless solo players (skins) → unassigned_flights', async () => {
    const roster = Array.from({ length: 5 }, (_, i) =>
      soloPlayer(`u${i}`, null),
    );
    const supabase = buildSupabaseMock([
      { data: makeGameRow2('skins'), error: null },
      { data: roster, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'unassigned_flights' });
  });

  it('>4 solo players, all with flights assigned → proceeds past guard', async () => {
    // All 5 players have flight_number set; guard should pass.
    const roster = [
      soloPlayer('u1', 1),
      soloPlayer('u2', 1),
      soloPlayer('u3', 1),
      soloPlayer('u4', 1),
      soloPlayer('u5', 2),
    ];
    // After both guards pass → pending_players check (RPC) → hcp updates → flip.
    const supabase = buildSupabaseMock([
      { data: makeGameRow2('skins'), error: null },
      { data: roster, error: null },
      // 5 hcp updates
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      // status flip
      { data: null, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });

  it('≤4 flightless solo players → guard skips (single-flight rule)', async () => {
    const roster = Array.from({ length: 4 }, (_, i) =>
      soloPlayer(`u${i}`, null),
    );
    const supabase = buildSupabaseMock([
      { data: makeGameRow2('stableford'), error: null },
      { data: roster, error: null },
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      { data: null, error: null }, // status flip
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });

  it('wolf with 5 flightless players → guard skips (wolf always single-flight)', async () => {
    const roster = Array.from({ length: 5 }, (_, i) =>
      soloPlayer(`u${i}`, null),
    );
    const supabase = buildSupabaseMock([
      { data: makeGameRow2('wolf'), error: null },
      { data: roster, error: null },
      // #969: 5 rotation-slot updates (one per active player), then 5
      // course_handicap updates, then the status flip.
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      { data: null, error: null }, // status flip
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });

  it('matchplay modes are unaffected — singles_matchplay skips flight guard', async () => {
    // The incomplete_sides guard runs first for matchplay; if sides are complete,
    // the flight guard must also be skipped (matchplay has 2 players — single-flight).
    const roster = [
      { user_id: 'u1', tee_gender: 'mens' as const, team_number: 1, flight_number: 1, withdrawn_at: null, users: { hcp_index: 10 } },
      { user_id: 'u2', tee_gender: 'mens' as const, team_number: 2, flight_number: 2, withdrawn_at: null, users: { hcp_index: 10 } },
    ];
    const supabase = buildSupabaseMock([
      { data: makeGameRow2('singles_matchplay'), error: null },
      { data: roster, error: null },
      // 2 × course_handicap, så status-flippen: 0 rader, altså en annen
      // caller vant kappløpet (derfor `started: false` under).
      WROTE_ROW,
      WROTE_ROW,
      { data: null, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });
});

// ─── unassigned_teams guard (#1669) ──────────────────────────────────────────

/** Spill-rad for et lag-format med eksplisitt team_size i mode_config. */
function makeTeamGameRow(game_mode: GameMode, team_size: number) {
  return {
    id: 'game-id',
    status: 'scheduled',
    hcp_allowance_pct: 100,
    tee_box_id: 'tee-id',
    game_mode,
    mode_config: { kind: game_mode, team_size },
    tee_boxes: VALID_TEE,
  };
}

function teamPlayer(
  userId: string,
  team_number: number | null,
  withdrawn_at: string | null = null,
) {
  return {
    user_id: userId,
    tee_gender: 'mens' as const,
    team_number,
    flight_number: team_number,
    withdrawn_at,
    users: { hcp_index: 10 },
  };
}

/** Kø-halen for et spill som passerer alle vakter: CH-updates → flip (profil-porten er en RPC, #2207). */
function passThroughQueue(roster: { user_id: string }[]) {
  return [
    ...roster.map(() => WROTE_ROW),
    { data: null, error: null }, // status flip
  ];
}

describe('startScheduledGame — unassigned_teams guard (#1669)', () => {
  it('best ball der ingen har lag → unassigned_teams', async () => {
    const roster = Array.from({ length: 4 }, (_, i) => teamPlayer(`u${i}`, null));
    const supabase = buildSupabaseMock([
      { data: makeTeamGameRow('best_ball', 2), error: null },
      { data: roster, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'unassigned_teams' });
  });

  it('best ball der én av fire mangler lag → unassigned_teams', async () => {
    const roster = [
      teamPlayer('u1', 1),
      teamPlayer('u2', 1),
      teamPlayer('u3', 2),
      teamPlayer('u4', null),
    ];
    const supabase = buildSupabaseMock([
      { data: makeTeamGameRow('best_ball', 2), error: null },
      { data: roster, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'unassigned_teams' });
  });

  it('best ball der alle har lag → passerer vakta', async () => {
    const roster = [
      teamPlayer('u1', 1),
      teamPlayer('u2', 1),
      teamPlayer('u3', 2),
      teamPlayer('u4', 2),
    ];
    const supabase = buildSupabaseMock([
      { data: makeTeamGameRow('best_ball', 2), error: null },
      { data: roster, error: null },
      ...passThroughQueue(roster),
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });

  it('par-stableford uten lag → unassigned_teams', async () => {
    const roster = [teamPlayer('u1', null), teamPlayer('u2', null)];
    const supabase = buildSupabaseMock([
      { data: makeTeamGameRow('stableford', 2), error: null },
      { data: roster, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'unassigned_teams' });
  });

  it('texas scramble uten lag → unassigned_teams', async () => {
    const roster = Array.from({ length: 8 }, (_, i) => teamPlayer(`u${i}`, null));
    const supabase = buildSupabaseMock([
      { data: makeTeamGameRow('texas_scramble', 4), error: null },
      { data: roster, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'unassigned_teams' });
  });

  it('trukket spiller uten lag blokkerer ikke starten', async () => {
    const roster = [
      teamPlayer('u1', 1),
      teamPlayer('u2', 1),
      teamPlayer('u3', null, '2026-01-01T00:00:00Z'),
    ];
    const supabase = buildSupabaseMock([
      { data: makeTeamGameRow('best_ball', 2), error: null },
      { data: roster, error: null },
      ...passThroughQueue(roster),
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });

  it('solo-format er upåvirket — solo-stableford uten lag starter', async () => {
    const roster = [teamPlayer('u1', null), teamPlayer('u2', null)];
    const supabase = buildSupabaseMock([
      { data: makeTeamGameRow('stableford', 1), error: null },
      { data: roster, error: null },
      ...passThroughQueue(roster),
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });

  it('skins uten lag er upåvirket', async () => {
    const roster = Array.from({ length: 4 }, (_, i) => teamPlayer(`u${i}`, null));
    const supabase = buildSupabaseMock([
      { data: makeTeamGameRow('skins', 1), error: null },
      { data: roster, error: null },
      ...passThroughQueue(roster),
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });

  it('matchplay er upåvirket — fourball med fulle sider passerer lag-vakta', async () => {
    const roster = [
      teamPlayer('u1', 1),
      teamPlayer('u2', 1),
      teamPlayer('u3', 2),
      teamPlayer('u4', 2),
    ];
    const supabase = buildSupabaseMock([
      { data: makeTeamGameRow('fourball_matchplay', 2), error: null },
      { data: roster, error: null },
      ...passThroughQueue(roster),
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: false });
  });

  it('matchplay uten sider gir fortsatt incomplete_sides, ikke unassigned_teams', async () => {
    const roster = [teamPlayer('u1', null), teamPlayer('u2', null)];
    const supabase = buildSupabaseMock([
      { data: makeTeamGameRow('singles_matchplay', 1), error: null },
      { data: roster, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'incomplete_sides' });
  });
});

// ─── #969 rotation slot drawn at start (Wolf / Round Robin) ───────────────────

describe('startScheduledGame — rotation slot at start (#969)', () => {
  function makeRotationGameRow(game_mode: GameMode) {
    return {
      id: 'game-id',
      status: 'scheduled',
      hcp_allowance_pct: 100,
      tee_box_id: 'tee-id',
      game_mode,
      mode_config: { kind: game_mode, team_size: 1 },
      tee_boxes: VALID_TEE,
    };
  }

  // Active roster row with null slots (the publish-time state for #969).
  const rot = (userId: string, withdrawn_at: string | null = null) => ({
    user_id: userId,
    tee_gender: 'mens' as const,
    team_number: null,
    flight_number: null,
    withdrawn_at,
    users: { hcp_index: 10 },
  });

  it('wolf med 2 aktive → rotation_player_count (for få), ingen flip', async () => {
    const roster = [rot('u1'), rot('u2')];
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow('wolf'), error: null },
      { data: roster, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({
      ok: false,
      reason: 'rotation_player_count',
      rotationMode: 'wolf',
      rotationActiveCount: 2,
    });
  });

  it('round_robin med 3 aktive → rotation_player_count (krever nøyaktig 4)', async () => {
    const roster = [rot('u1'), rot('u2'), rot('u3')];
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow('round_robin'), error: null },
      { data: roster, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({
      ok: false,
      reason: 'rotation_player_count',
      rotationMode: 'round_robin',
      rotationActiveCount: 3,
    });
  });

  it('trukkede spillere teller ikke i rotasjons-grensa', async () => {
    // 2 aktive + 1 trukket = 2 aktive → for få for Wolf.
    const roster = [rot('u1'), rot('u2'), rot('u3', '2026-01-01T00:00:00Z')];
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow('wolf'), error: null },
      { data: roster, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({
      ok: false,
      reason: 'rotation_player_count',
      rotationMode: 'wolf',
      rotationActiveCount: 2,
    });
  });

  // #2204: the rating check now runs with the other guards, before the
  // rotation slots are written. It used to write all four slots first.
  it('wolf med 4 aktive og en spiller uten rating for sitt tee-kjønn → tee_missing_rating og ingen rotasjonsskriving', async () => {
    const roster = [rot('u1'), rot('u2'), rot('u3'), { ...rot('u4'), tee_gender: 'ladies' as const }];
    const supabase = buildSupabaseMock([
      {
        data: {
          ...makeRotationGameRow('wolf'),
          tee_boxes: {
            ...VALID_TEE,
            slope_ladies: null,
            course_rating_ladies: null,
            par_total_ladies: null,
          },
        },
        error: null,
      },
      { data: roster, error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect({ result, slotWrites: teamNumberWrites(supabase).length }).toEqual({
      result: { ok: false, reason: 'tee_missing_rating' },
      slotWrites: 0,
    });
  });

  it('wolf med 3 aktive → tildeler 3 sammenhengende slots og starter', async () => {
    const roster = [rot('u1'), rot('u2'), rot('u3')];
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow('wolf'), error: null },
      { data: roster, error: null },
      // 3 slot updates + 3 course_handicap updates
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      // status flip — won the row
      { data: [{ id: 'game-id' }], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });

    // The integration writes the rotation slot per active player: contiguous
    // 1-3, team_number === flight_number, one per player.
    const slotWrites = (
      supabase as unknown as {
        __fromCalls: Array<{ method: string; args: unknown[] }>;
      }
    ).__fromCalls.filter(
      (c) =>
        c.method === 'update' &&
        typeof c.args[0] === 'object' &&
        c.args[0] !== null &&
        'team_number' in (c.args[0] as Record<string, unknown>),
    );
    expect(slotWrites).toHaveLength(3);
    const slots = slotWrites
      .map((c) => (c.args[0] as { team_number: number }).team_number)
      .sort((a, b) => a - b);
    expect(slots).toEqual([1, 2, 3]);
    expect(
      slotWrites.every((c) => {
        const p = c.args[0] as { team_number: number; flight_number: number };
        return p.team_number === p.flight_number;
      }),
    ).toBe(true);
  });

  it('round_robin med 4 aktive → tildeler slot og starter', async () => {
    const roster = [rot('u1'), rot('u2'), rot('u3'), rot('u4')];
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow('round_robin'), error: null },
      { data: roster, error: null },
      // 4 slot updates + 4 course_handicap updates
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      // status flip
      { data: [{ id: 'game-id' }], error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
  });

  // #2071: formater med fast spillertall uten rotasjon får samme vakt.
  it.each([
    ['acey_deucey', 3],
    ['mini_cup', 3],
    ['mixed_round', 3],
    ['mixed_round', 5],
    ['nines', 2],
    ['skins', 1],
    ['nassau', 1],
    ['bingo_bango_bongo', 1],
  ] as [GameMode, number][])(
    '%s med %i aktive → rotation_player_count, ingen flip, ingen slots (#2071)',
    async (mode, n) => {
      const roster = Array.from({ length: n }, (_, i) => rot(`u${i}`));
      const supabase = buildSupabaseMock([
        { data: makeRotationGameRow(mode), error: null },
        { data: roster, error: null },
      ]);
      const result = await startScheduledGame(supabase as never, 'game-id');
      expect(result).toEqual({
        ok: false,
        reason: 'rotation_player_count',
        rotationMode: mode,
        rotationActiveCount: n,
      });
      expect(statusFlipWrites(supabase)).toHaveLength(0);
      expect(teamNumberWrites(supabase)).toHaveLength(0);
    },
  );

  it('nines: trukket spiller teller ikke — 3 rader, én trukket → blokkert med 2 (#2071)', async () => {
    const roster = [rot('u1'), rot('u2'), rot('u3', '2026-01-01T00:00:00Z')];
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow('nines'), error: null },
      { data: roster, error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({
      ok: false,
      reason: 'rotation_player_count',
      rotationMode: 'nines',
      rotationActiveCount: 2,
    });
  });

  it.each([
    ['acey_deucey', 4],
    ['nines', 3],
  ] as [GameMode, number][])(
    '%s med %i aktive starter uten rotasjons-slots (#2071)',
    async (mode, n) => {
      const roster = Array.from({ length: n }, (_, i) => rot(`u${i}`));
      const supabase = buildSupabaseMock([
        { data: makeRotationGameRow(mode), error: null },
        { data: roster, error: null },
        // n course_handicap updates — no slot writes
        ...roster.map(() => WROTE_ROW),
        { data: [{ id: 'game-id' }], error: null },
      ]);
      const result = await startScheduledGame(supabase as never, 'game-id');
      expect(result).toEqual({ ok: true, started: true });
      expect(teamNumberWrites(supabase)).toHaveLength(0);
    },
  );

  // #3199: the seats are the organiser's draw, so a start keeps them and only
  // seats the players who have none (they signed up themselves).
  const fromCalls = (supabase: unknown) =>
    (supabase as { __fromCalls: Array<{ method: string; args: unknown[] }> }).__fromCalls;
  const seatWrites = (supabase: unknown) =>
    fromCalls(supabase)
      .filter(
        (c) =>
          c.method === 'update' &&
          typeof c.args[0] === 'object' &&
          c.args[0] !== null &&
          'team_number' in c.args[0],
      )
      .map((c) => c.args[0]);
  const seated = (userId: string, seat: number) => ({
    ...rot(userId),
    team_number: seat,
    flight_number: 1,
  });

  it.each(['mini_cup', 'mixed_round'] as const)('%s med alle fire plassene satt → starter uten å røre dem', async (mode) => {
    const roster = [seated('u1', 3), seated('u2', 1), seated('u3', 4), seated('u4', 2)];
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow(mode), error: null },
      { data: roster, error: null },
      ...roster.map(() => WROTE_ROW),
      { data: [{ id: 'game-id' }], error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
    expect(seatWrites(supabase)).toEqual([]);
  });

  it.each(['mini_cup', 'mixed_round'] as const)('%s: spillere uten plass får de ledige, og en trukket spiller gir fra seg sin', async (mode) => {
    const roster = [
      seated('u1', 2),
      rot('u2'),
      { ...seated('gone', 3), withdrawn_at: '2026-01-01T00:00:00Z' },
      rot('u3'),
      seated('u4', 1),
    ];
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow(mode), error: null },
      { data: roster, error: null },
      // 3 seat updates + 5 course_handicap updates
      ...Array.from({ length: 8 }, () => WROTE_ROW),
      { data: [{ id: 'game-id' }], error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
    expect(seatWrites(supabase)).toEqual([
      { team_number: 3, flight_number: 1 },
      { team_number: 4, flight_number: 1 },
      { team_number: null, flight_number: null },
    ]);
  });

  it.each(['mini_cup', 'mixed_round'] as const)('%s: ledige plasser deles ut etter når spillerne bekreftet, de ubekreftede sist', async (mode) => {
    const confirmed = (userId: string, accepted_at: string | null) => ({ ...rot(userId), accepted_at });
    // The database gives the rows in any order. Ola and Kari never confirmed,
    // so they come last, by user id.
    const roster = [
      confirmed('ola', null),
      confirmed('kari', null),
      confirmed('per', '2026-12-20T18:00:00.5+00:00'),
      confirmed('siri', '2026-12-20T18:00:00+00:00'),
    ];
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow(mode), error: null },
      { data: roster, error: null },
      // 4 seat updates + 4 course_handicap updates
      ...Array.from({ length: 8 }, () => WROTE_ROW),
      { data: [{ id: 'game-id' }], error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });

    const calls = fromCalls(supabase);
    const seatOf = new Map<unknown, unknown>();
    calls.forEach((c, i) => {
      if (c.method !== 'update' || !(c.args[0] as object) || !('team_number' in (c.args[0] as object))) return;
      const who = calls.slice(i).find((n) => n.method === 'eq' && n.args[0] === 'user_id');
      seatOf.set(who?.args[1], (c.args[0] as { team_number: number }).team_number);
    });
    expect([...seatOf]).toEqual([['siri', 1], ['per', 2], ['kari', 3], ['ola', 4]]);
    // The order is read from the row, so the read has to ask for the column.
    const columns = calls.filter((c) => c.method === 'select').map((c) => String(c.args[0]));
    expect(columns.some((s) => s.includes('hcp_index') && s.includes('accepted_at'))).toBe(true);
  });

  it.each(['mini_cup', 'mixed_round'] as const)('%s: 0 rader fra en plass → db_players, ingen flip', async (mode) => {
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow(mode), error: null },
      { data: [rot('u1'), rot('u2'), rot('u3'), rot('u4')], error: null },
      { data: [], error: null },
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'db_players' });
    expect(statusFlipWrites(supabase)).toHaveLength(0);
  });

  // 0282: databasen teller plassene i selve starten. Noen kan ha gått ut etter
  // at spillerlista ble lest, og da skal svaret si hvor mange som er igjen.
  it.each(['mini_cup', 'mixed_round'] as const)('%s: databasen nekter starten → svaret kommer fra spillerlista slik den er nå', async (mode) => {
    const start = (rosterNow: unknown[]) =>
      startScheduledGame(
        buildSupabaseMock([
          { data: makeRotationGameRow(mode), error: null },
          { data: [seated('u1', 1), seated('u2', 2), seated('u3', 3), seated('u4', 4)], error: null },
          ...Array.from({ length: 4 }, () => WROTE_ROW),
          { data: null, error: { code: 'P0001', message: 'mini_cup_needs_four_seats' } },
          { data: makeRotationGameRow(mode), error: null },
          { data: rosterNow, error: null },
        ]) as never,
        'game-id',
      );
    const three = [seated('u1', 1), seated('u2', 2), seated('u3', 3)];
    expect(await start(three)).toEqual({
      ok: false,
      reason: 'rotation_player_count',
      rotationMode: mode,
      rotationActiveCount: 3,
    });
    // Fire igjen (et bytte rakk å bli ferdig): ingenting er galt lenger.
    expect(await start([...three, seated('u5', 4)])).toEqual({ ok: false, reason: 'db_game' });
  });

  // #1871: samme felle på rotasjons-slotene. Null rader tilbake betyr at
  // ingen slot ble skrevet, og en wolf-runde uten rotasjon skal ikke starte.
  it('0 rader fra en rotasjons-slot → db_players, ingen flip', async () => {
    const roster = [rot('u1'), rot('u2'), rot('u3')];
    const supabase = buildSupabaseMock([
      { data: makeRotationGameRow('wolf'), error: null },
      { data: roster, error: null },
      // første slot-skriv traff null rader
      { data: [], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'db_players' });
    expect(statusFlipWrites(supabase)).toHaveLength(0);
  });
});

// ─── greensome: urørt lag-slag-forslag re-deriveres ved start (#1628) ─────────

describe('startScheduledGame — greensome team_strokes_override (#1628)', () => {
  // VALID_TEE har slope 113 og course_rating == par, så rått banehandicap ==
  // HCP-indeksen. Side 1 er 50/3 → 60/40 gir 22 (det lagrede forslaget); rettes
  // den ene spilleren til +2 blir 50/-2 → 19.
  const STORED = { team1: 22, team2: 10 };

  function greensomeGameRow(modeConfig: Record<string, unknown>) {
    return {
      id: 'game-id',
      status: 'scheduled',
      hcp_allowance_pct: 100,
      tee_box_id: 'tee-id',
      game_mode: 'greensome_matchplay',
      mode_config: {
        kind: 'greensome_matchplay',
        team_size: 2,
        teams_count: 2,
        allowance_pct: 100,
        ...modeConfig,
      },
      tee_boxes: VALID_TEE,
    };
  }

  /** Side 1 = 50 + `side1b`, side 2 = 12 + 9 (uendret). */
  function greensomeRoster(side1b: number) {
    return [
      { user_id: 'u1', tee_gender: 'mens' as const, team_number: 1, withdrawn_at: null, users: { hcp_index: 50 } },
      { user_id: 'u2', tee_gender: 'mens' as const, team_number: 1, withdrawn_at: null, users: { hcp_index: side1b } },
      { user_id: 'u3', tee_gender: 'mens' as const, team_number: 2, withdrawn_at: null, users: { hcp_index: 12 } },
      { user_id: 'u4', tee_gender: 'mens' as const, team_number: 2, withdrawn_at: null, users: { hcp_index: 9 } },
    ];
  }

  /** Alle games-UPDATE-er som skriver mode_config (ikke status-flippen). */
  function configWrites(supabase: unknown) {
    return (
      supabase as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls.filter(
      (c) =>
        c.table === 'games' &&
        c.method === 'update' &&
        typeof c.args[0] === 'object' &&
        c.args[0] !== null &&
        'mode_config' in (c.args[0] as Record<string, unknown>),
    );
  }

  it('handicap rettet mellom generering og start: urørt forslag re-deriveres, resten av mode_config overlever', async () => {
    const roster = greensomeRoster(-2);
    const supabase = buildSupabaseMock([
      {
        data: greensomeGameRow({
          team_strokes_override: STORED,
          team_strokes_override_auto: STORED,
        }),
        error: null,
      },
      { data: roster, error: null },
      WROTE_ROW, // 4 × course_handicap
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW, // mode_config-oppdateringen
      { data: [{ id: 'game-id' }], error: null }, // status flip
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });

    const writes = configWrites(supabase);
    expect(writes).toHaveLength(1);
    expect((writes[0].args[0] as { mode_config: unknown }).mode_config).toEqual({
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 100,
      team_strokes_override: { team1: 19, team2: 10 },
      team_strokes_override_auto: { team1: 19, team2: 10 },
    });
  });

  it('hånd-redigert forslag: mode_config røres ikke', async () => {
    const roster = greensomeRoster(-2);
    const supabase = buildSupabaseMock([
      {
        data: greensomeGameRow({
          team_strokes_override: { team1: 7, team2: 10 },
          team_strokes_override_auto: STORED,
        }),
        error: null,
      },
      { data: roster, error: null },
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null }, // status flip
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
    expect(configWrites(supabase)).toHaveLength(0);
  });

  it('kamp generert før #1628 (uten auto-spor): mode_config røres ikke', async () => {
    const roster = greensomeRoster(-2);
    const supabase = buildSupabaseMock([
      { data: greensomeGameRow({ team_strokes_override: STORED }), error: null },
      { data: roster, error: null },
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null }, // status flip
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
    expect(configWrites(supabase)).toHaveLength(0);
  });

  it('mode_config-skrivingen feiler: spillet forblir scheduled (db_game), retry re-deriverer', async () => {
    const roster = greensomeRoster(-2);
    const supabase = buildSupabaseMock([
      {
        data: greensomeGameRow({
          team_strokes_override: STORED,
          team_strokes_override_auto: STORED,
        }),
        error: null,
      },
      { data: roster, error: null },
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      { data: null, error: { message: 'boom' } }, // mode_config-oppdateringen
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'db_game' });
  });

  // #1871: samme utfall uten feilkanal — skrivet traff null rader fordi en
  // policy filtrerte raden bort. Runden skal ikke starte med et lag-slag-
  // forslag som ikke ble skrevet.
  it('0 rader fra mode_config-skrivet → db_game, ingen flip', async () => {
    const roster = greensomeRoster(-2);
    const supabase = buildSupabaseMock([
      {
        data: greensomeGameRow({
          team_strokes_override: STORED,
          team_strokes_override_auto: STORED,
        }),
        error: null,
      },
      { data: roster, error: null },
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      { data: [], error: null }, // mode_config traff null rader
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'db_game' });
    expect(statusFlipWrites(supabase)).toHaveLength(0);
  });
});

// ─── decided_by_withdrawal (#1814) ────────────────────────────────────────────

/**
 * En cup-kamp der noen har trukket seg og konvoluttregelen alt har avgjort
 * utfallet skal ALDRI starte. Grunnen er sin egen — `incomplete_sides` ville
 * utløst «auto-start blokkert»-varselet til arrangøren for noe hen selv
 * bestemte (cron-sida av det ligger i `autoStartBlocked.test.ts`).
 */
function cupGameRow(opts: {
  game_mode: GameMode;
  team_size: number;
  scheduled_tee_off_at: string | null;
  withdrawal_play_on?: boolean;
  tournament_id?: string | null;
}) {
  return {
    id: 'game-id',
    name: 'Kamp 3',
    status: 'scheduled',
    hcp_allowance_pct: 100,
    tee_box_id: 'tee-id',
    game_mode: opts.game_mode,
    mode_config: {
      kind: opts.game_mode,
      team_size: opts.team_size,
      teams_count: 2,
      ...(opts.withdrawal_play_on ? { withdrawal_play_on: true } : {}),
    },
    tournament_id: opts.tournament_id === undefined ? 'cup-1' : opts.tournament_id,
    scheduled_tee_off_at: opts.scheduled_tee_off_at,
    tee_boxes: VALID_TEE,
  };
}

const TEE_OFF = '2026-09-10T08:00:00.000Z';
const WITHDREW_EARLY = '2026-09-09T20:00:00.000Z';

function withdrawn(userId: string, team_number: number, at: string) {
  return { ...PLAYER(userId, team_number), withdrawn_at: at };
}

describe('startScheduledGame — decided_by_withdrawal (#1814)', () => {
  it('nekter å starte en singles-cupkamp der motstanderen har trukket seg', async () => {
    const supabase = buildSupabaseMock([
      {
        data: cupGameRow({
          game_mode: 'singles_matchplay',
          team_size: 1,
          scheduled_tee_off_at: TEE_OFF,
        }),
        error: null,
      },
      {
        data: [PLAYER('a1', 1), withdrawn('b1', 2, WITHDREW_EARLY)],
        error: null,
      },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'decided_by_withdrawal' });
    // Ingen status-flipp: kampen blir stående `scheduled` for godt.
    expect(statusFlipWrites(supabase)).toHaveLength(0);
  });

  it('starter en fourball med «makkeren spiller alene» — én aktiv per side er nok', async () => {
    const supabase = buildSupabaseMock([
      {
        data: cupGameRow({
          game_mode: 'fourball_matchplay',
          team_size: 2,
          scheduled_tee_off_at: TEE_OFF,
          withdrawal_play_on: true,
        }),
        error: null,
      },
      {
        data: [
          PLAYER('a1', 1),
          withdrawn('a2', 1, WITHDREW_EARLY),
          PLAYER('b1', 2),
          PLAYER('b2', 2),
        ],
        error: null,
      },
      // profil-sjekken: alle tre aktive er fullførte
      WROTE_ROW, // course_handicap a1
      WROTE_ROW, // course_handicap a2
      WROTE_ROW, // course_handicap b1
      WROTE_ROW, // course_handicap b2
      { data: [{ id: 'game-id' }], error: null }, // status-flipp
      { data: [], error: null }, // pending signup-requests
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
  });

  it('avgjør den samme fourballen uten flagget — kampen spilles ikke', async () => {
    const supabase = buildSupabaseMock([
      {
        data: cupGameRow({
          game_mode: 'fourball_matchplay',
          team_size: 2,
          scheduled_tee_off_at: TEE_OFF,
        }),
        error: null,
      },
      {
        data: [
          PLAYER('a1', 1),
          withdrawn('a2', 1, WITHDREW_EARLY),
          PLAYER('b1', 2),
          PLAYER('b2', 2),
        ],
        error: null,
      },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'decided_by_withdrawal' });
  });

  it('rører ikke et frittstående spill (tournament_id null) — regelen gjelder kun cup', async () => {
    const supabase = buildSupabaseMock([
      {
        data: cupGameRow({
          game_mode: 'singles_matchplay',
          team_size: 1,
          scheduled_tee_off_at: TEE_OFF,
          tournament_id: null,
        }),
        error: null,
      },
      {
        data: [PLAYER('a1', 1), withdrawn('b1', 2, WITHDREW_EARLY)],
        error: null,
      },
    ]);

    // Uten cup-regelen faller den tilbake til den vanlige side-vakta.
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'incomplete_sides' });
  });
});

// #3174: Jon signed up on the round and is in none of its matches.
describe('startScheduledGame — a player in no match of the round', () => {
  const card = (links = {}) => ({
    data: { ...cupGameRow({ game_mode: 'solo_strokeplay', team_size: 1, scheduled_tee_off_at: null }), is_round_card: true, source_game_id: null, ...links },
    error: null,
  });
  const roster = (withdrawn: string | null = null) => ({
    data: [PLAYER('kari'), { ...PLAYER('jon', null), withdrawn_at: withdrawn }],
    error: null,
  });
  const inMatches = [{ data: [{ id: 'match-1' }], error: null }, { data: [{ user_id: 'kari' }], error: null }];

  it('holds the start, and writes nothing', async () => {
    const supabase = buildSupabaseMock([card(), roster(), ...inMatches, { data: [], error: null }]);
    expect(await startScheduledGame(supabase as never, 'game-1')).toEqual({ ok: false, reason: 'player_outside_matches' });
    expect(supabase.__fromCalls.some((c) => c.method === 'update')).toBe(false);
    expect(supabase.__fromCalls.find((c) => c.method === 'select')!.args[0]).toContain('source_game_id');
  });

  it.each([
    ['who has withdrawn does not hold it', card(), roster('2026-12-20T10:00:00Z'), inMatches],
    ['on an ordinary round is not asked about', card({ is_round_card: false, tournament_id: null }), roster(), []],
  ])('a player %s', async (_what, game, players, reads) => {
    const supabase = buildSupabaseMock([game, players, ...reads, { data: [], error: null }]);
    expect(await startScheduledGame(supabase as never, 'game-1')).not.toMatchObject({ reason: 'player_outside_matches' });
    expect(supabase.__fromCalls.filter((c) => c.method === 'eq' && c.args[0] === 'source_game_id').length > 0).toBe(reads.length > 0);
  });

  // An ordinary cup match has its sides on the page, so the message is about them.
  it('without a side in an ordinary cup match: the message is about the sides', async () => {
    const single = card({ is_round_card: false, game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 } });
    const supabase = buildSupabaseMock([], {}, {
      byTable: {
        games: [single, { data: [], error: null }, { data: [], error: null }],
        game_players: [{ data: [PLAYER('kari', 1), PLAYER('jon', null)], error: null }],
      },
    });
    expect(await startScheduledGame(supabase as never, 'game-1')).toEqual({ ok: false, reason: 'incomplete_sides' });
  });

  // The start time of the match has passed, whoever asks: the cron, the button
  // or a visit to the page. The start reads the round twice: its tees, and
  // whether it has started.
  const match = card({ is_round_card: false, source_game_id: 'round', game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 } });
  const sides = { data: [PLAYER('kari', 1), PLAYER('nina', 2)], error: null };
  const round = (status: string, withdrawn_at: string | null = null, links = {}) => ({
    data: {
      status,
      game_mode: 'best_ball',
      mode_config: { kind: 'best_ball', team_size: 2 },
      is_round_card: false,
      tournament_id: 'cup-1',
      scheduled_tee_off_at: null,
      game_players: [{ user_id: 'kari', team_number: 1, withdrawn_at: null }, { user_id: 'nina', team_number: 2, withdrawn_at }],
      ...links,
    },
    error: null,
  });
  const WITHDREW = '2026-12-20T10:00:00Z';
  it.each([
    ['the round is scheduled', round('scheduled'), 'waits_for_round'],
    ['the round was decided by a withdrawal', round('scheduled', WITHDREW), null],
    ['the round is a scorecard with one of its players left', round('scheduled', WITHDREW, { is_round_card: true }), 'waits_for_round'],
    ['the round is being played', round('active'), null],
  ])('a match, when %s', async (_what, read, reason) => {
    const supabase = buildSupabaseMock([], { incomplete_profile_ids: [] }, {
      byTable: { games: [match, read, read, WROTE_ROW, WROTE_ROW], game_players: [sides, WROTE_ROW, WROTE_ROW] },
    });
    const result = await startScheduledGame(supabase as never, 'game-1');
    if (reason) expect(result).toEqual({ ok: false, reason });
    else expect(result).not.toMatchObject({ reason: 'waits_for_round' });
    expect(statusFlipWrites(supabase).length > 0).toBe(!reason);
  });

  // A split cup day: the best ball is both a match and the scorecard. Decided, it
  // never starts, so Kari and Per keep the strokes on their own singles match.
  const LEFT = { source_game_id: null, mode_config: { kind: 'singles_matchplay', team_size: 1, left_round_id: 'round' } };
  it.each([
    ['decided by a withdrawal: the match leaves it', round('scheduled', WITHDREW), LEFT],
    ['already being played when the player withdrew', round('active', WITHDREW), null],
    ['a scorecard everybody has left', round('scheduled', WITHDREW, { is_round_card: true, game_players: [{ user_id: 'nina', team_number: 2, withdrawn_at: WITHDREW }] }), null],
  ])('the round is %s', async (_what, read, left) => {
    const supabase = buildSupabaseMock([], { incomplete_profile_ids: [] }, {
      byTable: { games: [match, read, read, WROTE_ROW, WROTE_ROW], game_players: [sides, WROTE_ROW, WROTE_ROW] },
    });
    expect(await startScheduledGame(supabase as never, 'game-1')).toEqual({ ok: true, started: true, ...(left && { leftRound: true }) });
    const writes = supabase.__fromCalls.filter((c) => c.table === 'games' && c.method === 'update');
    expect(writes.map((c) => c.args[0])).toEqual([{ status: 'active', started_at: expect.any(String), ...left }]);
  });

  it('the write fails: the match is still planned, and still on its round', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const supabase = buildSupabaseMock([], { incomplete_profile_ids: [] }, {
      byTable: { games: [match, round('scheduled', WITHDREW), round('scheduled', WITHDREW), { data: null, error: { message: 'timeout' } }], game_players: [sides, WROTE_ROW, WROTE_ROW] },
    });
    expect(await startScheduledGame(supabase as never, 'game-1')).toEqual({ ok: false, reason: 'db_game' });
    // One write takes both the status and the link, so none of them stands alone.
    expect(supabase.__fromCalls.filter((c) => c.table === 'games' && c.method === 'update')).toHaveLength(1);
    spy.mockRestore();
  });

  it('a failed read of the matches is a database error, not a start', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const supabase = buildSupabaseMock([card(), roster(), { data: null, error: { message: 'timeout' } }]);
    expect(await startScheduledGame(supabase as never, 'game-1')).toEqual({ ok: false, reason: 'db_players' });
    spy.mockRestore();
  });
});

// #3174: the organiser may have changed the tee on the round only (an older app
// writes nothing on the match), and the two are played at once.
describe('startScheduledGame — the match takes the tee from its round', () => {
  // HI 10: 14 on the match's own tee (REAL_TEE, #1691), 10 on RED for men, 12 for women.
  const RED = { ...REAL_TEE, slope_mens: 113, course_rating_mens: 72, slope_ladies: 113, course_rating_ladies: 74 };
  const match = (over = {}) => ({
    data: {
      ...cupGameRow({ game_mode: 'singles_matchplay', team_size: 1, scheduled_tee_off_at: null }),
      hcp_allowance_pct: 100, course_id: 'course', tee_box_id: 'yellow', tee_boxes: REAL_TEE, source_game_id: 'round', ...over,
    },
    error: null,
  });
  type OnRound = { user_id: string; tee_gender: string; tee_box_id: string | null; tee_box: object | null };
  const onRound = (user_id: string, over: Partial<OnRound> = {}): OnRound => ({ user_id, tee_gender: 'mens', tee_box_id: null, tee_box: null, ...over });
  const round = (players: OnRound[], over = {}) => ({
    data: { status: 'active', course_id: 'course', tee_box_id: 'yellow', tee_boxes: REAL_TEE, game_players: players, ...over },
    error: null,
  });
  const row = (id: string, side: number, over = {}) => ({ ...PLAYER(id, side), tee_box_id: null, tee_box: null, ...over });

  async function start(read: object, { rows = [row('ola', 1), row('kari', 2)], game = match() } = {}) {
    const supabase = buildSupabaseMock([], { incomplete_profile_ids: [] }, {
      byTable: { games: [game, read, read, WROTE_ROW], game_players: [{ data: rows, error: null }, WROTE_ROW, WROTE_ROW] },
    });
    const result = await startScheduledGame(supabase as never, 'game-1');
    const written = supabase.__fromCalls
      .filter((c) => c.table === 'game_players' && c.method === 'update')
      .map((c) => c.args[0] as Record<string, unknown>);
    return { result, written, flips: statusFlipWrites(supabase).length };
  }
  const STARTED = { ok: true, started: true };

  it.each<[string, object, object]>([
    ['the tee of one player', round([onRound('ola', { tee_box_id: 'red', tee_box: RED }), onRound('kari')]), { course_handicap: 10, tee_box_id: 'red', tee_gender: 'mens' }],
    ['the tee of the whole round', round([onRound('ola'), onRound('kari', { tee_box_id: 'yellow', tee_box: REAL_TEE })], { tee_box_id: 'red', tee_boxes: RED }), { course_handicap: 10, tee_box_id: 'red', tee_gender: 'mens' }],
    ['the category', round([onRound('ola', { tee_box_id: 'red', tee_box: RED, tee_gender: 'ladies' }), onRound('kari')]), { course_handicap: 12, tee_box_id: 'red', tee_gender: 'ladies' }],
  ])('changed on the round only: %s', async (_what, read, ola) => {
    const { result, written } = await start(read);
    expect(result).toEqual(STARTED);
    expect(written[0]).toMatchObject(ola);
    // The match's own tee stands as null on the row (#3105).
    expect(written[1]).toMatchObject({ course_handicap: 14, tee_box_id: null, tee_gender: 'mens' });
  });

  it('a start that stopped half-way gives the same numbers again', async () => {
    const read = round([onRound('ola', { tee_box_id: 'red', tee_box: RED }), onRound('kari')]);
    const first = await start(read);
    const again = await start(read, { rows: [row('ola', 1, { tee_box_id: 'red', tee_box: RED }), row('kari', 2)] });
    expect(again.written).toEqual(first.written);
    expect(again.written[0]).toMatchObject({ course_handicap: 10 });
  });

  it('the tee on the round has no rating at all: the start says so and writes nothing', async () => {
    const read = round([onRound('ola', { tee_box_id: 'red', tee_box: { ...RED, slope_mens: null, slope_ladies: null, slope_juniors: null } }), onRound('kari')]);
    expect(await start(read)).toEqual({ result: { ok: false, reason: 'tee_missing_rating' }, written: [], flips: 0 });
  });

  it('a failed read of the round is a database error, not a start', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await start({ data: null, error: { message: 'timeout' } })).toEqual({ result: { ok: false, reason: 'db_players' }, written: [], flips: 0 });
    spy.mockRestore();
  });

  const red = onRound('ola', { tee_box_id: 'red', tee_box: RED });
  it.each<[string, object, ReturnType<typeof match>]>([
    ['the round is on another course', round([red, onRound('kari')], { course_id: 'other' }), match()],
    ['the player is not on the round', round([onRound('kari')]), match()],
    ['the match reads no round', round([red]), match({ source_game_id: null })],
  ])('the row keeps its own tee: %s', async (_what, read, game) => {
    const { written } = await start(read, { game });
    expect(written[0]).toMatchObject({ course_handicap: 14 });
    expect(written[0]).not.toHaveProperty('tee_box_id');
    expect(written[0]).not.toHaveProperty('tee_gender');
  });
});

describe('startScheduledGame — a match in a running round counts with the handicap of the round (#3174)', () => {
  const IDS = ['ola', 'per', 'kari', 'anne'];
  const INDEX: Record<string, number> = { ola: 8.6, per: 10.3, kari: 17.9, anne: 24.2 };
  const rawOf = (id: string) => rawCourseHandicap({ hcpIndex: INDEX[id]!, slope: 135, courseRating: 74.5, par: 72 });
  const MODES: [GameMode, number, number][] = [
    ['singles_matchplay', 1, 100],
    ['fourball_matchplay', 2, 100],
    ['foursomes_matchplay', 2, 100],
    ['greensome_matchplay', 2, 100],
    ['chapman_matchplay', 2, 100],
    ['gruesome_matchplay', 2, 100],
    ['best_ball', 2, 85],
  ];

  async function start(
    [game_mode, team_size, hcp_allowance_pct]: [GameMode, number, number],
    { now = INDEX, onRound, over = {}, config = {} }: {
      /** The players' handicap index when the match starts. */
      now?: Record<string, number>;
      /** What the round froze. `null`: nothing. */
      onRound: (id: string) => number | null;
      /** The round's own fields. */
      over?: object;
      config?: object;
    },
  ) {
    const ids = team_size === 1 ? ['ola', 'kari'] : IDS;
    const base = cupGameRow({ game_mode, team_size, scheduled_tee_off_at: null });
    const game = {
      ...base, hcp_allowance_pct, course_id: 'course', tee_boxes: REAL_TEE, source_game_id: 'round',
      mode_config: { ...base.mode_config, allowance_pct: 100, ...config },
    };
    const round = {
      data: {
        status: 'active', course_id: 'course', tee_box_id: 'tee-id', tee_boxes: REAL_TEE,
        game_players: ids.map((user_id) => ({
          user_id, tee_gender: 'mens', tee_box_id: null, tee_box: null, raw_course_handicap: onRound(user_id), team_number: 1, withdrawn_at: null,
        })),
        ...over,
      },
      error: null,
    };
    const rows = ids.map((id, i) => ({
      ...PLAYER(id, i < ids.length / 2 ? 1 : 2), users: { hcp_index: now[id]! }, tee_box_id: null, tee_box: null,
    }));
    const supabase = buildSupabaseMock([], { incomplete_profile_ids: [] }, {
      byTable: { games: [{ data: game, error: null }, round, round, WROTE_ROW, WROTE_ROW], game_players: [{ data: rows, error: null }, ...ids.map(() => WROTE_ROW)] },
    });
    expect(await startScheduledGame(supabase as never, 'game-1')).toMatchObject({ ok: true, started: true });
    const updates = (table: string) =>
      supabase.__fromCalls.filter((c) => c.table === table && c.method === 'update').map((c) => c.args[0] as Record<string, unknown>);
    return { handicaps: updates('game_players'), config: updates('games').find((u) => 'mode_config' in u)?.mode_config };
  }
  const nothing = () => null;
  /** Two of them changed their handicap while the round was played. */
  const LATER = { ...INDEX, ola: 20, kari: 3.2 };

  it.each(MODES)('%s: an ordinary start freezes the same numbers as before', async (...mode) => {
    const before = await start(mode, { onRound: nothing });
    expect(await start(mode, { onRound: rawOf })).toEqual(before);
  });

  it.each(MODES)('%s: a handicap changed after the round started does not move the match', async (...mode) => {
    const asRound = await start(mode, { onRound: nothing });
    expect(await start(mode, { onRound: rawOf, now: LATER })).toEqual(asRound);
    expect(await start(mode, { onRound: nothing, now: LATER })).not.toEqual(asRound);
  });

  it('the percentage is taken of the unrounded number', async () => {
    const [ola] = (await start(['best_ball', 2, 85], { onRound: rawOf, now: LATER })).handicaps;
    const raw = rawOf('ola');
    expect(ola).toMatchObject({ raw_course_handicap: raw, full_course_handicap: roundHalfUp(raw), course_handicap: roundHalfUp(raw * 0.85) });
  });

  it('the strokes of a greensome team come from the same numbers', async () => {
    const greensome: [GameMode, number, number] = ['greensome_matchplay', 2, 100];
    const suggested = { team1: 99, team2: 98 };
    const config = { team_strokes_override: suggested, team_strokes_override_auto: suggested };
    const asRound = await start(greensome, { onRound: nothing, config });
    expect(asRound.config).toBeDefined();
    expect((await start(greensome, { onRound: rawOf, now: LATER, config })).config).toEqual(asRound.config);
  });

  // A best ball a withdrawal decided never starts, and its singles match is played alone.
  const DECIDED = {
    status: 'scheduled', game_mode: 'best_ball', mode_config: { kind: 'best_ball', team_size: 2 }, is_round_card: false, tournament_id: 'cup-1', scheduled_tee_off_at: null,
    game_players: [['ola', 1, null], ['kari', 1, null], ['nina', 2, '2026-12-20T10:00:00Z']].map(([user_id, team_number, withdrawn_at]) => ({
      user_id, team_number, withdrawn_at, tee_gender: 'mens', tee_box_id: null, tee_box: null, raw_course_handicap: 1,
    })),
  };
  it.each<[string, object]>([
    ['is on another course', { course_id: 'other' }],
    ['never started', DECIDED],
  ])('the round %s: the handicap the player has now', async (_what, over) => {
    const { handicaps } = await start(MODES[0]!, { onRound: rawOf, now: LATER, over });
    const now = (await start(MODES[0]!, { onRound: nothing, now: LATER })).handicaps;
    expect(handicaps.map((h) => h.raw_course_handicap)).toEqual(now.map((h) => h.raw_course_handicap));
  });
});

// ─── cup_finished (#2214) ─────────────────────────────────────────────────────

/**
 * A finished cup stands. A match that never started must not start afterwards
 * — not by the cron sweep, the E1 fallback, the admin button or the app — and
 * the refusal writes nothing. The check runs before the tee check, so a match
 * without a tee in a finished cup is still `cup_finished` (silent), never the
 * structural `tee_missing` that would send the organiser «auto-start blokkert».
 */
describe('startScheduledGame — cup_finished (#2214)', () => {
  const cupMatch = (tournament: { status: string } | null, withTee = true) => ({
    ...cupGameRow({ game_mode: 'singles_matchplay', team_size: 1, scheduled_tee_off_at: TEE_OFF }),
    ...(withTee ? {} : { tee_box_id: null, tee_boxes: null }),
    tournament,
  });
  const writes = (supabase: unknown) =>
    (supabase as { __fromCalls: Array<{ method: string }> }).__fromCalls.filter((c) =>
      ['update', 'insert', 'upsert', 'delete'].includes(c.method),
    );

  it('refuses a match in a finished cup and writes nothing', async () => {
    const supabase = buildSupabaseMock([
      { data: cupMatch({ status: 'finished' }), error: null },
      { data: [PLAYER('a1', 1), PLAYER('b1', 2)], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect({ result, writes: writes(supabase).length }).toEqual({
      result: { ok: false, reason: 'cup_finished' },
      writes: 0,
    });
  });

  it('a match without a tee in a finished cup is cup_finished, not tee_missing', async () => {
    const supabase = buildSupabaseMock([
      { data: cupMatch({ status: 'finished' }, false), error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: false, reason: 'cup_finished' });
  });

  it.each([
    ['an active cup', { status: 'active' }],
    ['an unreadable cup (null embed)', null],
  ])('starts a match in %s as before', async (_label, tournament) => {
    const supabase = buildSupabaseMock([
      { data: cupMatch(tournament), error: null },
      { data: [PLAYER('a1', 1), PLAYER('b1', 2)], error: null },
      WROTE_ROW, // course_handicap a1
      WROTE_ROW, // course_handicap b1
      { data: [{ id: 'game-id' }], error: null }, // status flip
      { data: [], error: null }, // pending signup requests
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
  });
});

// ─── #2210: formats with their own percentage freeze the full CH ─────────────

describe('startScheduledGame — handicapprosenten følger formatet (#2210)', () => {
  it('fourball lagret med 85 fryser fullt banehandicap', async () => {
    // REAL_TEE, HI 10, mens → raw CH 14. 85 % would freeze 12, and fourball's
    // own mode_config percentage would then be deducted on top of that.
    const roster = [
      teamPlayer('u1', 1),
      teamPlayer('u2', 1),
      teamPlayer('u3', 2),
      teamPlayer('u4', 2),
    ];
    const supabase = buildSupabaseMock([
      {
        data: {
          ...makeTeamGameRow('fourball_matchplay', 2),
          hcp_allowance_pct: 85,
          mode_config: {
            kind: 'fourball_matchplay',
            team_size: 2,
            teams_count: 2,
            allowance_pct: 90,
          },
          tee_boxes: REAL_TEE,
        },
        error: null,
      },
      { data: roster, error: null },
      ...passThroughQueue(roster),
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');

    expect(result).toEqual({ ok: true, started: false });
    const frozen = (
      supabase as unknown as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls
      .filter(
        (c) =>
          c.table === 'game_players' &&
          c.method === 'update' &&
          'course_handicap' in (c.args[0] as Record<string, unknown>),
      )
      .map((c) => (c.args[0] as { course_handicap: number }).course_handicap);
    expect(frozen).toEqual([14, 14, 14, 14]);
  });
});

// ─── #2660: a league flight freezes with the league's share and cap ──────────

describe('startScheduledGame — ligaens andel og tak på slag (#2660)', () => {
  const frozenHandicaps = (supabase: unknown) =>
    (
      supabase as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls
      .filter(
        (c) =>
          c.table === 'game_players' &&
          c.method === 'update' &&
          'course_handicap' in (c.args[0] as Record<string, unknown>),
      )
      .map((c) => (c.args[0] as { course_handicap: number }).course_handicap);

  it.each<[string, number | null, number[]]>([
    // REAL_TEE, mens: HI 10 → raw CH 14 → 75 % = 10.5 → 11. HI 54 → raw CH
    // 67 → 75 % = 50.25 → 50, and the cap of 32 makes it 32.
    ['75 % og maks 32 slag', 32, [11, 32]],
    ['75 % uten tak', null, [11, 50]],
  ])('stableford med %s', async (_label, maxStrokes, expected) => {
    const roster = [
      soloPlayer('u1', null),
      { ...soloPlayer('u2', null), users: { hcp_index: 54 } },
    ];
    const supabase = buildSupabaseMock([
      {
        data: {
          ...makeGameRow2('stableford'),
          hcp_allowance_pct: 75,
          hcp_max_strokes: maxStrokes,
          tee_boxes: REAL_TEE,
        },
        error: null,
      },
      { data: roster, error: null },
      ...passThroughQueue(roster),
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');

    expect(result).toEqual({ ok: true, started: false });
    expect(frozenHandicaps(supabase)).toEqual(expected);
  });

  // F1 (NGF 3.1b, s. 31): the score differential's net double bogey needs the
  // full course handicap, so the start freezes it next to the playing one.
  // Same roster: HI 10 → 14, HI 54 → 67, before the share and the cap.
  it('fryser fullt banehandicap ved siden av spillehandicapet', async () => {
    const roster = [
      soloPlayer('u1', null),
      { ...soloPlayer('u2', null), users: { hcp_index: 54 } },
    ];
    const supabase = buildSupabaseMock([
      {
        data: {
          ...makeGameRow2('stableford'),
          hcp_allowance_pct: 75,
          hcp_max_strokes: 32,
          tee_boxes: REAL_TEE,
        },
        error: null,
      },
      { data: roster, error: null },
      ...passThroughQueue(roster),
    ]);

    await startScheduledGame(supabase as never, 'game-id');

    const frozen = (
      supabase as unknown as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls
      .filter(
        (c) =>
          c.table === 'game_players' &&
          c.method === 'update' &&
          'course_handicap' in (c.args[0] as Record<string, unknown>),
      )
      .map((c) => c.args[0]);
    expect(frozen).toEqual([
      { course_handicap: 11, full_course_handicap: 14, raw_course_handicap: expect.any(Number) },
      { course_handicap: 32, full_course_handicap: 67, raw_course_handicap: expect.any(Number) },
    ]);
    // #2997: the invariant the column comment states, full = round(raw).
    for (const row of frozen as Array<{ full_course_handicap: number; raw_course_handicap: number }>) {
      expect(roundHalfUp(row.raw_course_handicap)).toBe(row.full_course_handicap);
    }
  });
});

// ─── #2924: the share is taken of the unrounded course handicap ──────────────

/**
 * WHS rule 6.2a: the percentage is applied to the UNROUNDED course handicap
 * and rounded once. The rulebook's own example on 125 / 71.0 / 71 at 85 %:
 * HI 8.6 → 9.513 × 0.85 = 8.086 → 8 (rounding first gave 10 → 8.5 → 9), and
 * HI 10.3 → 11.394 × 0.85 = 9.685 → 10 (rounding first gave 11 → 9.35 → 9).
 */
describe('startScheduledGame — andelen av urundet banehandicap (#2924)', () => {
  const RULEBOOK_TEE = {
    ...VALID_TEE,
    slope_mens: 125,
    course_rating_mens: 71.0,
    par_total_mens: 71,
  };

  it('stableford 85 %: HI 8.6 fryses til 8 og HI 10.3 til 10', async () => {
    const roster = [
      { ...soloPlayer('u1', null), users: { hcp_index: 8.6 } },
      { ...soloPlayer('u2', null), users: { hcp_index: '10.3' } },
    ];
    const supabase = buildSupabaseMock([
      {
        data: {
          ...makeGameRow2('stableford'),
          hcp_allowance_pct: 85,
          tee_boxes: RULEBOOK_TEE,
        },
        error: null,
      },
      { data: roster, error: null },
      ...passThroughQueue(roster),
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');

    expect(result).toEqual({ ok: true, started: false });
    const frozen = (
      supabase as unknown as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls
      .filter(
        (c) =>
          c.table === 'game_players' &&
          c.method === 'update' &&
          'course_handicap' in (c.args[0] as Record<string, unknown>),
      )
      .map((c) => (c.args[0] as { course_handicap: number }).course_handicap);
    expect(frozen).toEqual([8, 10]);
  });
});

// ─── #2204: readStartBlock reads the reason without starting ─────────────────

/**
 * The game pages ask `readStartBlock` why a round would not start. It must
 * never write, and a read that fails or a game that is no longer scheduled
 * gives `null`: a transient error must not show up as a block.
 */
describe('readStartBlock (#2204)', () => {
  const writes = (supabase: unknown) =>
    (supabase as { __fromCalls: Array<{ method: string }> }).__fromCalls.filter((c) =>
      ['update', 'insert', 'upsert', 'delete'].includes(c.method),
    );

  it('gives the block and writes nothing', async () => {
    const supabase = buildSupabaseMock([
      { data: { ...makeGameRow('wolf', 1), mode_config: { kind: 'wolf', team_size: 1 } }, error: null },
      { data: [PLAYER('u1', null), PLAYER('u2', null)], error: null },
    ]);

    const block = await readStartBlock(supabase as never, 'game-id');
    expect({ block, writes: writes(supabase).length }).toEqual({
      block: { reason: 'rotation_player_count', rotationMode: 'wolf', rotationActiveCount: 2 },
      writes: 0,
    });
  });

  it.each<[string, QueryResult[], Parameters<typeof buildSupabaseMock>[2]]>([
    ['the game read fails', [{ data: null, error: { message: 'timeout', code: '' } }], undefined],
    [
      'the profile RPC fails',
      [
        { data: makeGameRow('stableford', 1), error: null },
        { data: [PLAYER('u1', null)], error: null },
      ],
      { rpcErrors: { incomplete_profile_ids: { message: 'boom' } } },
    ],
    ['the game is not scheduled', [{ data: { ...makeGameRow('stableford', 1), status: 'draft' }, error: null }], undefined],
    ['the game is already active', [{ data: { ...makeGameRow('stableford', 1), status: 'active' }, error: null }], undefined],
  ])('gives null when %s, and writes nothing', async (_label, queue, opts) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const supabase = buildSupabaseMock(queue, {}, opts);

    const block = await readStartBlock(supabase as never, 'game-id');
    expect({ block, writes: writes(supabase).length }).toEqual({ block: null, writes: 0 });
  });
});

// ─── shamble freezes with the game's percentage (#2570) ──────────────────────

/**
 * #2570: shamble and champagne scramble use `games.hcp_allowance_pct`. The
 * start freezes the percentage of the raw value on each row. VALID_TEE is the
 * neutral tee (slope 113, CR = par), so the raw course handicap equals the
 * index: 20 → 16 at 80 %. A gross round is stored with 100 (gamePayload), so
 * it freezes the full 20.
 */
describe('startScheduledGame — shamble med handicapprosent (#2570)', () => {
  async function frozenHandicap(pct: number, variant: 'shamble' | 'champagne') {
    const supabase = buildSupabaseMock([
      {
        data: {
          id: 'game-id',
          status: 'scheduled',
          hcp_allowance_pct: pct,
          tee_box_id: 'tee-id',
          game_mode: 'shamble',
          mode_config: {
            kind: 'shamble',
            team_size: 4,
            teams_count: 1,
            shamble_variant: variant,
            shamble_count: 2,
            shamble_scoring: pct === 100 ? 'gross' : 'net',
          },
          tee_boxes: VALID_TEE,
        },
        error: null,
      },
      {
        // A full team of four: since #2569 a team of one in a game à 4 is
        // outside the team-size rule and the start guard says uneven_teams.
        data: ['user-1', 'user-2', 'user-3', 'user-4'].map((id) => ({
          ...PLAYER(id, 1),
          users: { hcp_index: 20 },
        })),
        error: null,
      },
      WROTE_ROW, // course_handicap × 4
      WROTE_ROW,
      WROTE_ROW,
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null }, // status flip
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });
    const chUpdate = (
      supabase as unknown as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls.find((c) => c.table === 'game_players' && c.method === 'update');
    return chUpdate?.args[0];
  }

  it('shamble netto 80 %: rått 20 fryses til 16', async () => {
    expect(await frozenHandicap(80, 'shamble')).toEqual({
      course_handicap: 16,
      full_course_handicap: 20,
      raw_course_handicap: 20,
    });
  });

  it('champagne netto 80 %: rått 20 fryses til 16', async () => {
    expect(await frozenHandicap(80, 'champagne')).toEqual({
      course_handicap: 16,
      full_course_handicap: 20,
      raw_course_handicap: 20,
    });
  });

  it('brutto (lagret 100): rått 20 fryses fullt', async () => {
    expect(await frozenHandicap(100, 'shamble')).toEqual({
      course_handicap: 20,
      full_course_handicap: 20,
      raw_course_handicap: 20,
    });
  });
});

// ─── #2939 (F3): both frozen numbers round 0,5 up ────────────────────────────

describe('startScheduledGame — 0,5 rounds up in both frozen numbers (#2939, F3)', () => {
  it('index 33,9 on 85/70,0/72 freezes 24 and 24, not a full course handicap of 23', async () => {
    // raw = 33,9 × 85/113 + (70 − 72) = 23,5 exactly (28 815 / 1 130 − 2), but
    // 23,499999999999996 in floating point. NGF 6.2a rounds 0,5 up: 24.
    const tee = { ...REAL_TEE, slope_mens: 85, course_rating_mens: 70, par_total_mens: 72 };
    const supabase = buildSupabaseMock([
      {
        data: {
          id: 'game-id',
          status: 'scheduled',
          hcp_allowance_pct: 100,
          tee_box_id: 'tee-id',
          game_mode: 'stableford',
          mode_config: { kind: 'stableford', team_size: 1 },
          tee_boxes: tee,
        },
        error: null,
      },
      {
        data: [
          {
            user_id: 'user-1',
            tee_gender: 'mens',
            team_number: null,
            withdrawn_at: null,
            users: { hcp_index: 33.9 },
          },
        ],
        error: null,
      },
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null },
    ]);

    const result = await startScheduledGame(supabase as never, 'game-id');
    expect(result).toEqual({ ok: true, started: true });

    const chUpdate = (
      supabase as unknown as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls.find((c) => c.table === 'game_players' && c.method === 'update');
    expect(chUpdate?.args[0]).toEqual({
      course_handicap: 24,
      full_course_handicap: 24,
      raw_course_handicap: expect.any(Number),
    });
    const written = chUpdate?.args[0] as { full_course_handicap: number; raw_course_handicap: number };
    expect(roundHalfUp(written.raw_course_handicap)).toBe(written.full_course_handicap);
  });
});

// ─── #3105: a player's own tee ───────────────────────────────────────────────

/**
 * The prod example (#3105): stableford at 100 %, four men, one from red and
 * three from yellow, par 72 on both. Red has CR 64,6 / slope 112 for men, so
 * index 23,6 gives 23,6 × 112 / 113 + (64,6 − 72) = 15,99 → 16. From yellow
 * (CR 70,1 / slope 125) the same index gives 24.
 */
describe('startScheduledGame — spillerens egen tee (#3105)', () => {
  const YELLOW = { ...VALID_TEE, slope_mens: 125, course_rating_mens: 70.1, par_total_mens: 72 };
  const RED: TeeBoxRatings = { ...VALID_TEE, slope_mens: 112, course_rating_mens: 64.6, par_total_mens: 72 };

  function frozenRows(supabase: unknown) {
    return (
      supabase as {
        __fromCalls: Array<{ table: string; method: string; args: unknown[] }>;
      }
    ).__fromCalls
      .filter(
        (c) =>
          c.table === 'game_players' &&
          c.method === 'update' &&
          'course_handicap' in (c.args[0] as Record<string, unknown>),
      )
      .map(
        (c) =>
          c.args[0] as {
            course_handicap: number;
            full_course_handicap: number;
            raw_course_handicap: number;
          },
      );
  }

  function roster(kariTee: { tee_box_id: string | null; tee_box: TeeBoxRatings | null }) {
    return [
      { ...soloPlayer('jorgen', null), users: { hcp_index: 12.4 } },
      { ...soloPlayer('kari', null), users: { hcp_index: 23.6 }, ...kariTee },
      { ...soloPlayer('ola', null), users: { hcp_index: 8.1 } },
      { ...soloPlayer('per', null), users: { hcp_index: 18 } },
    ];
  }

  async function start(kariTee: { tee_box_id: string | null; tee_box: TeeBoxRatings | null }) {
    const players = roster(kariTee);
    const supabase = buildSupabaseMock([
      { data: { ...makeGameRow2('stableford'), tee_boxes: YELLOW }, error: null },
      { data: players, error: null },
      ...passThroughQueue(players),
    ]);
    const result = await startScheduledGame(supabase as never, 'game-id');
    return { result, frozen: frozenRows(supabase) };
  }

  it('spilleren fra rød fryses fra rød: 16, 16 og 15,99; de tre på gul fra gul', async () => {
    const { result, frozen } = await start({ tee_box_id: 'tee-red', tee_box: RED });

    expect(result).toEqual({ ok: true, started: false });
    expect(frozen).toHaveLength(4);
    const kari = frozen[1];
    expect(kari.course_handicap).toBe(16);
    expect(kari.full_course_handicap).toBe(16);
    expect(kari.raw_course_handicap).toBeCloseTo(15.99, 2);
    // Yellow: 12,4 → 11,82 → 12 · 8,1 → 7,06 → 7 · 18 → 18,01 → 18.
    expect([frozen[0], frozen[2], frozen[3]].map((f) => f.course_handicap)).toEqual([12, 7, 18]);
  });

  it('samme spiller uten egen tee fryses fra rundens tee: 24', async () => {
    const { frozen } = await start({ tee_box_id: null, tee_box: null });

    expect(frozen[1].course_handicap).toBe(24);
    expect(frozen[1].full_course_handicap).toBe(24);
    expect([frozen[0], frozen[2], frozen[3]].map((f) => f.course_handicap)).toEqual([12, 7, 18]);
  });

  it('spillerens tee uten tall for kategorien stopper starten før noe skrives', async () => {
    const { result, frozen } = await start({
      tee_box_id: 'tee-red',
      tee_box: { ...RED, slope_mens: null, course_rating_mens: null, par_total_mens: null },
    });

    expect(result).toMatchObject({ ok: false, reason: 'tee_missing_rating' });
    expect(frozen).toHaveLength(0);
  });
});

// ─── a whole field at once ───────────────────────────────────────────────────

describe('startScheduledGame — the handicaps of a whole field are written in groups of 20', () => {
  const FIELD = Array.from({ length: 45 }, (_, i) => ({
    ...PLAYER(`user-${i}`, null),
    flight_number: Math.floor(i / 4) + 1,
  }));

  /** The start of a 45-player round. The writes take a tick each and are counted while they are open. */
  async function startField(writes: QueryResult[]) {
    const supabase = buildSupabaseMock([], {}, {
      byTable: {
        games: [
          { data: { ...makeGameRow('stableford', 1), mode_config: { kind: 'stableford', team_size: 1 } }, error: null },
          { data: [{ id: 'game-id' }], error: null },
        ],
        game_players: [{ data: FIELD, error: null }, ...writes],
      },
    });
    const seen = { open: 0, most: 0, done: 0, doneAtFlip: null as number | null };
    type Builder = {
      update: (patch: Record<string, unknown>) => Builder;
      then: (ok?: (v: QueryResult) => unknown, bad?: (e: unknown) => unknown) => Promise<unknown>;
    };
    const client = supabase as unknown as { from: (table: string) => Builder };
    const from = client.from;
    client.from = (table) => {
      const builder = from(table);
      const update = builder.update;
      const settle = builder.then;
      builder.update = (patch) => {
        if ('status' in patch) seen.doneAtFlip = seen.done;
        if ('course_handicap' in patch) {
          builder.then = async (ok, bad) => {
            seen.open += 1;
            seen.most = Math.max(seen.most, seen.open);
            await new Promise((resolve) => setTimeout(resolve, 0));
            seen.open -= 1;
            seen.done += 1;
            return settle(ok, bad);
          };
        }
        return update(patch);
      };
      return builder;
    };
    const result = await startScheduledGame(supabase as never, 'game-id');
    return { result, seen, supabase };
  }

  it('45 players: 20 writes at a time, all done before the round is active', async () => {
    const { result, seen } = await startField(FIELD.map(() => WROTE_ROW));
    expect(result).toEqual({ ok: true, started: true });
    expect(seen).toEqual({ open: 0, most: 20, done: 45, doneAtFlip: 45 });
  });

  it('one of 45 hits no row: db_players, the player is named in the log, and the round stays scheduled', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    log.mockClear(); // earlier tests in this file leave the spy, with its calls
    const { result, seen, supabase } = await startField(
      FIELD.map((_, i) => (i === 30 ? { data: [], error: null } : WROTE_ROW)),
    );
    expect(result).toEqual({ ok: false, reason: 'db_players' });
    expect(statusFlipWrites(supabase)).toHaveLength(0);
    expect(seen.done).toBe(45);
    expect(log.mock.calls.map((c) => c[1])).toEqual([
      expect.objectContaining({ gameId: 'game-id', userId: 'user-30' }),
    ]);
    log.mockRestore();
  });
});

// #3174: a cup and a league round take the category from the profile, so a woman
// on a tee with men's numbers only plays from those, as in any other round.
describe('startScheduledGame — a tee without numbers for the category', () => {
  const MENS_ONLY = {
    ...VALID_TEE, slope_mens: 125, course_rating_mens: 70.1, par_total_mens: 72,
    slope_ladies: null, course_rating_ladies: null, par_total_ladies: null,
  };
  const IN_CUP = { tournament_id: 'cup-1', league_round_id: null };
  const writes = (supabase: unknown) =>
    (supabase as { __fromCalls: Array<{ table: string; method: string; args: unknown[] }> }).__fromCalls
      .filter((c) => c.table === 'game_players' && c.method === 'update')
      .map((c) => c.args[0] as Record<string, unknown>);
  async function start(game: object, tee: object = MENS_ONLY, own: object = {}) {
    const row = cupGameRow({ game_mode: 'singles_matchplay', team_size: 1, scheduled_tee_off_at: null });
    const players = [
      { ...PLAYER('kari', 1), tee_gender: 'ladies' as const, users: { hcp_index: 23.6 }, ...own },
      { ...PLAYER('ola', 2), users: { hcp_index: 23.6 } },
    ];
    const supabase = buildSupabaseMock([
      { data: { ...row, tee_boxes: tee, ...game }, error: null },
      { data: players, error: null },
      WROTE_ROW,
      WROTE_ROW,
      { data: [{ id: 'game-id' }], error: null },
    ]);
    return { result: await startScheduledGame(supabase as never, 'game-id'), rows: writes(supabase) };
  }

  it.each([
    ['a cup match', IN_CUP],
    ['a league flight', { tournament_id: null, league_round_id: 'round-1' }],
  ])('%s starts on the men’s numbers, and the row says so', async (_label, game) => {
    const { result, rows } = await start(game);
    expect(result).toMatchObject({ ok: true, started: true });
    expect(rows[0]).toMatchObject({ tee_gender: 'mens', course_handicap: 24 });
    // The same numbers as the man beside her, and his row keeps its category.
    expect(rows[1]).toMatchObject({ course_handicap: 24 });
    expect(rows[1]).not.toHaveProperty('tee_gender');
  });

  it('her own tee decides, not the round’s', async () => {
    const { result, rows } = await start(IN_CUP, VALID_TEE, { tee_box_id: 'own', tee_box: MENS_ONLY });
    expect(result).toMatchObject({ ok: true });
    expect(rows[0]).toMatchObject({ tee_gender: 'mens', course_handicap: 24 });
  });

  it('ladies’ numbers added after the cup was made: she plays from those', async () => {
    const withLadies = { ...MENS_ONLY, slope_ladies: 113, course_rating_ladies: 72, par_total_ladies: 72 };
    const { rows } = await start(IN_CUP, withLadies);
    // 23.6 × 113 / 113 + (72 − 72) = 23.6 → 24 · the men’s 24.2 → 24 as well, so the raw number tells them apart.
    expect(rows[0]).toMatchObject({ raw_course_handicap: 23.6 });
    expect(rows[0]).not.toHaveProperty('tee_gender');
  });

  it('a tee without any numbers still stops the start', async () => {
    const none = { ...MENS_ONLY, slope_mens: null, slope_juniors: null };
    expect((await start(IN_CUP, none)).result).toEqual({ ok: false, reason: 'tee_missing_rating' });
  });

  it('any other round: the organiser chose the category, so the start stops as before', async () => {
    expect((await start({ tournament_id: null, league_round_id: null })).result).toEqual({ ok: false, reason: 'tee_missing_rating' });
  });

  it('the team strokes in a greensome are counted from the same numbers', async () => {
    const config = { kind: 'greensome_matchplay', team_size: 2, teams_count: 2 };
    const stale = { team1: 1, team2: 1 };
    const row = cupGameRow({ game_mode: 'greensome_matchplay', team_size: 2, scheduled_tee_off_at: null });
    const run = async (teeGender: 'mens' | 'ladies') => {
      const players = [
        { ...PLAYER('kari', 1), tee_gender: teeGender, users: { hcp_index: 23.6 } },
        { ...PLAYER('ola', 1), users: { hcp_index: 10 } },
        { ...PLAYER('per', 2), users: { hcp_index: 10 } },
        { ...PLAYER('pal', 2), users: { hcp_index: 10 } },
      ];
      const supabase = buildSupabaseMock([
        { data: { ...row, tee_boxes: MENS_ONLY, mode_config: { ...config, team_strokes_override: stale, team_strokes_override_auto: stale } }, error: null },
        { data: players, error: null },
        ...players.map(() => WROTE_ROW),
        WROTE_ROW,
        { data: [{ id: 'game-id' }], error: null },
      ]);
      expect(await startScheduledGame(supabase as never, 'game-id')).toMatchObject({ ok: true });
      const calls = (supabase as unknown as { __fromCalls: Array<{ table: string; method: string; args: unknown[] }> }).__fromCalls;
      return calls
        .filter((c) => c.table === 'games' && c.method === 'update')
        .map((c) => (c.args[0] as { mode_config?: { team_strokes_override?: object } }).mode_config?.team_strokes_override)
        .find(Boolean);
    };
    const hers = await run('ladies');
    expect(hers).toBeDefined();
    expect(hers).not.toEqual(stale);
    expect(hers).toEqual(await run('mens'));
  });
});
