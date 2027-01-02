import { describe, it, expect, vi, beforeEach } from 'vitest';
import { notifyOrganizerIfAllDelivered } from '@/lib/notifications/organizerNotices';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * Type A (#1918): leverings-regelen, uten transport rundt.
 *
 * Kjernen ble trukket ut av server-action-en så native-appen kan levere lagkort
 * gjennom `app/api/games/[id]/submit-team` uten å kopiere regelen. Her testes
 * utfallene den svarer med — portene, idempotensen og hvem som varsles.
 *
 * #2203: leveringsvarselet går til arrangøren (`games.created_by`), ikke til
 * admin-ene, og uten e-post. Hvem som er mottaker per kort, bor i
 * `lib/games/organizerNoticeRules.test.ts`; her bevises koblingen.
 *
 * Det fila bevisst IKKE re-asserterer: søsken-kaskaden (#1466), som har sin
 * egen dekning gjennom action-en i
 * `app/[locale]/games/[id]/submit/actions.test.ts`, og hvem som er attestant
 * (#543), som bor i `lib/games/flightScope.test.ts`.
 *
 * Klienten er et argument, så testen sender inn to FIFO-mocker: kallerens
 * klient (webbens RLS-klient / rutas admin-klient) og admin-klienten kjernen
 * selv henter for lag-bredden.
 */

const revalidatePathMock = vi.fn();
const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
  revalidateTag: (...args: unknown[]) => revalidateTagMock(...args),
}));

// #2203: «alle har levert» has its own suite (organizerNotices.test.ts); here
// only that a delivery asks for it.
// The shared double lives in lib/notifications/__mocks__/organizerNotices.ts.
vi.mock('@/lib/notifications/organizerNotices');
const notifyOrganizerIfAllDeliveredMock = vi.mocked(notifyOrganizerIfAllDelivered);

// A delivery reads no address for anyone (#2203: no mail per delivery).
const getPrivateUserFieldsMock = vi.fn();
vi.mock('@/lib/users/privateUserFields', () => ({
  getPrivateUserFields: (...args: unknown[]) => getPrivateUserFieldsMock(...args),
}));

const notifyMock = vi.fn<
  (...args: unknown[]) => Promise<{ shouldAlsoSendMail: boolean }>
>(async () => ({ shouldAlsoSendMail: true }));
vi.mock('@/lib/notifications/notify', () => ({
  notify: (...args: unknown[]) => notifyMock(...args),
}));

let adminMock: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

// #2200: the flight rule has its own tests (flightDelivery.test.ts); here the
// loader is the boundary, and the core is tested for what it does with it.
const loadCardsMock = vi.fn<
  (...args: unknown[]) => Promise<{ userId: string; name: string | null; isGuest: boolean; missingHoles?: number }[]>
>(async () => []);
vi.mock('@/lib/games/loadFlightDelivery', () => ({
  loadFlightDeliveryCards: (...args: unknown[]) => loadCardsMock(...args),
}));

import { submitScorecardCore } from './submitScorecardCore';

type CoreClient = Parameters<typeof submitScorecardCore>[0];
const asClient = (mock: ReturnType<typeof buildSupabaseMock>) =>
  mock as unknown as CoreClient;

const GAME_ID = 'game-1';
const USER_ID = 'user-1';
const ORG_ID = 'org-1';

function activeGame(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Vinter-cup',
    status: 'active',
    require_peer_approval: false,
    game_mode: 'stableford',
    hole_from: 1,
    hole_to: 18,
    tournament_id: null,
    source_game_id: null,
    is_round_card: false,
    created_by: ORG_ID,
    ...overrides,
  };
}

/** Every `notify` call of one kind, as `{ userId, payload }`. */
function notified(kind: string) {
  return notifyMock.mock.calls
    .map((c) => c[0] as { userId: string; kind: string; payload: Record<string, unknown> })
    .filter((c) => c.kind === kind);
}

function membership(overrides: Record<string, unknown> = {}) {
  return {
    withdrawn_at: null,
    submitted_at: null,
    team_number: null,
    ...overrides,
  };
}

/** Hver UPDATE som ble sendt, uansett klient. Tom = ingenting ble skrevet. */
function updateCalls(mock: ReturnType<typeof buildSupabaseMock>) {
  return mock.__fromCalls.filter((c) => c.method === 'update');
}

beforeEach(() => {
  vi.clearAllMocks();
  adminMock = buildSupabaseMock([]);
});

describe('submitScorecardCore — portene', () => {
  it.each([
    {
      navn: 'spillet finnes ikke',
      queue: [{ data: null, error: null }],
      reason: 'not_found',
    },
    {
      navn: 'runden er ferdig',
      queue: [{ data: activeGame({ status: 'finished' }), error: null }],
      reason: 'not_active',
    },
    {
      navn: 'kalleren er ikke med i spillet',
      queue: [
        { data: activeGame(), error: null },
        { data: null, error: null },
      ],
      reason: 'not_player',
    },
    {
      navn: 'spilleren har trukket seg (#387)',
      queue: [
        { data: activeGame(), error: null },
        {
          data: membership({ withdrawn_at: '2026-06-05T10:00:00Z' }),
          error: null,
        },
      ],
      reason: 'withdrawn',
    },
  ])('$navn → $reason, ingenting skrives', async ({ queue, reason }) => {
    const supabase = buildSupabaseMock(queue);

    const result = await submitScorecardCore(
      asClient(supabase),
      GAME_ID,
      USER_ID,
    );

    expect(result).toEqual({ ok: false, reason });
    expect(updateCalls(supabase)).toEqual([]);
    expect(adminMock.__fromCalls).toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
    expect(notifyOrganizerIfAllDeliveredMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('#1918: en fremmed får `not_player`, ikke en 0-rads «alt levert»', async () => {
    // Bevisst avvik fra dagens web-oppførsel: før falt `meRow == null` gjennom
    // til UPDATE-en, traff 0 rader og svarte som suksess. På en offentlig rute
    // ville det gitt en fremmed 200 «alt levert».
    const supabase = buildSupabaseMock([
      { data: activeGame(), error: null },
      { data: null, error: null },
    ]);

    const result = await submitScorecardCore(
      asClient(supabase),
      GAME_ID,
      'en-fremmed',
    );

    expect(result).toEqual({ ok: false, reason: 'not_player' });
    // Oppslaget gjaldt den som ringte, og stoppet der.
    expect(
      supabase.__fromCalls.some(
        (c) => c.method === 'eq' && c.args[0] === 'user_id' && c.args[1] === 'en-fremmed',
      ),
    ).toBe(true);
    expect(updateCalls(supabase)).toEqual([]);
  });
});

describe('submitScorecardCore — levering', () => {
  it('solo: markerer egen rad og varsler arrangøren, uten e-post og uten å lese hen', async () => {
    const supabase = buildSupabaseMock([
      { data: activeGame(), error: null },
      { data: membership(), error: null },
      // UPDATE returnerer den treffede raden via .select('user_id').
      { data: [{ user_id: USER_ID }], error: null },
      { data: { name: 'Ola Nordmann' }, error: null }, // innsenderens navn
    ]);
    // notify svarer «utenfor appen» (standard i mocken): leveringen sender likevel
    // ingen e-post (eierens svar 2026-10-05).

    const result = await submitScorecardCore(
      asClient(supabase),
      GAME_ID,
      USER_ID,
    );

    expect(result).toEqual({ ok: true, alreadySubmitted: false, submitted: 1, alsoDelivered: 0 });

    // Egen-rads-formen: kallerens klient skriver; admin-klienten røres ikke.
    expect(updateCalls(supabase)).toHaveLength(1);
    expect(adminMock.__fromCalls).toEqual([]);
    expect(
      supabase.__fromCalls.some(
        (c) => c.method === 'is' && c.args[0] === 'submitted_at' && c.args[1] === null,
      ),
    ).toBe(true);
    // Arrangøren står i spill-lesingen …
    expect(
      String(supabase.__fromCalls.find((c) => c.table === 'games' && c.method === 'select')?.args[0]),
    ).toContain('created_by');
    // … og den eneste users-lesingen er innsenderens eget navn. Ingen admin-liste,
    // ingen arrangør-rad (RLS skjuler en arrangør som ikke spiller), ingen adresse.
    const userReads = supabase.__fromCalls.filter((c) => c.table === 'users' && c.method === 'eq');
    expect(userReads.map((c) => c.args)).toEqual([['id', USER_ID]]);
    expect(supabase.__fromCalls.some((c) => c.method === 'eq' && c.args[0] === 'is_admin')).toBe(false);
    expect(getPrivateUserFieldsMock).not.toHaveBeenCalled();

    expect(notifyMock).toHaveBeenCalledTimes(1);
    expect(notified('scorecard_submitted')).toEqual([
      {
        userId: ORG_ID,
        kind: 'scorecard_submitted',
        payload: { game_id: GAME_ID, game_name: 'Vinter-cup', player_name: 'Ola Nordmann', player_id: USER_ID },
      },
    ]);
    expect(notifyOrganizerIfAllDeliveredMock.mock.calls).toEqual([[GAME_ID, USER_ID, 'submitScorecard']]);

    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
    expect(revalidatePathMock).toHaveBeenCalledWith('/games/game-1');
  });

  it('arrangøren leverer sitt eget kort: ingen leveringsvarsel', async () => {
    const supabase = buildSupabaseMock([
      { data: activeGame(), error: null },
      { data: membership(), error: null },
      { data: [{ user_id: ORG_ID }], error: null },
      { data: { name: 'Kari Arrangør' }, error: null },
    ]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, ORG_ID);

    expect(result).toMatchObject({ ok: true, submitted: 1 });
    expect(notified('scorecard_submitted')).toEqual([]);
    // «Alle har levert» spørres likevel; O10 avgjøres der.
    expect(notifyOrganizerIfAllDeliveredMock.mock.calls).toEqual([[GAME_ID, ORG_ID, 'submitScorecard']]);
  });

  it('spill uten arrangør (created_by null): ingen leveringsvarsel til noen', async () => {
    const supabase = buildSupabaseMock([
      { data: activeGame({ created_by: null }), error: null },
      { data: membership(), error: null },
      { data: [{ user_id: USER_ID }], error: null },
      { data: { name: 'Ola Nordmann' }, error: null },
    ]);

    await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID);

    expect(notified('scorecard_submitted')).toEqual([]);
  });

  it('kortgodkjenning, arrangøren i samme flight: bare peer_approval_request, ingen scorecard_submitted', async () => {
    const supabase = buildSupabaseMock([
      { data: activeGame({ require_peer_approval: true }), error: null },
      { data: membership(), error: null },
      { data: [{ user_id: USER_ID }], error: null },
      // The peers query is built before the Promise.all, so it resolves first.
      {
        data: [
          { user_id: USER_ID, flight_number: 1, withdrawn_at: null },
          { user_id: ORG_ID, flight_number: 1, withdrawn_at: null },
        ],
        error: null,
      },
      { data: { name: 'Ola Nordmann' }, error: null },
    ]);

    await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID);

    expect(notified('peer_approval_request').map((c) => c.userId)).toEqual([ORG_ID]);
    expect(notified('scorecard_submitted')).toEqual([]);
  });

  it('#3174: en gjest i flighten blir ikke bedt om å godkjenne', async () => {
    const supabase = buildSupabaseMock([
      { data: activeGame({ require_peer_approval: true }), error: null },
      { data: membership(), error: null },
      { data: [{ user_id: USER_ID }], error: null },
      {
        data: [
          { user_id: USER_ID, flight_number: 1, withdrawn_at: null, users: { is_guest: false } },
          { user_id: ORG_ID, flight_number: 1, withdrawn_at: null, users: { is_guest: false } },
          { user_id: 'gjest', flight_number: 1, withdrawn_at: null, users: { is_guest: true } },
        ],
        error: null,
      },
      { data: { name: 'Ola Nordmann' }, error: null },
    ]);

    await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID);

    expect(notified('peer_approval_request').map((c) => c.userId)).toEqual([ORG_ID]);
  });

  it('lag (#1453): greensome markerer hele lagets aktive, uleverte rader via admin-klienten', async () => {
    const supabase = buildSupabaseMock([
      { data: activeGame({ game_mode: 'greensome_matchplay' }), error: null },
      { data: membership({ team_number: 1 }), error: null },
      { data: { name: 'Anders Berg' }, error: null }, // innsenderens navn
    ]);
    adminMock = buildSupabaseMock([
      { data: [{ user_id: USER_ID }, { user_id: 'mate-2' }], error: null },
    ]);

    const result = await submitScorecardCore(
      asClient(supabase),
      GAME_ID,
      USER_ID,
    );

    expect(result).toEqual({ ok: true, alreadySubmitted: false, submitted: 2, alsoDelivered: 0 });

    // Lag-bredden går via admin-klienten; kallerens klient skriver ingenting.
    expect(updateCalls(supabase)).toEqual([]);
    const admin = adminMock.__fromCalls;
    // #2200: service-rollen hopper over triggerens aktør og vakta, så patchen
    // sier selv hvem som leverte lagkortet, og tar aldri med seg en godkjenning
    // (en godkjenning på et ulevert kort er en tilstand 0191 nekter).
    expect(admin.find((c) => c.method === 'update')?.args[0]).toEqual({
      submitted_at: expect.any(String),
      rejection_reason: null,
      submitted_by_user_id: USER_ID,
      approved_at: null,
      approved_by_user_id: null,
    });
    expect(
      admin.some((c) => c.table === 'game_players' && c.method === 'update'),
    ).toBe(true);
    expect(
      admin.some(
        (c) => c.method === 'eq' && c.args[0] === 'game_id' && c.args[1] === GAME_ID,
      ),
    ).toBe(true);
    expect(
      admin.some(
        (c) => c.method === 'eq' && c.args[0] === 'team_number' && c.args[1] === 1,
      ),
    ).toBe(true);
    // Trukne og alt-leverte lagkamerater skal ikke røres.
    expect(
      admin.some((c) => c.method === 'is' && c.args[0] === 'withdrawn_at'),
    ).toBe(true);
    expect(
      admin.some((c) => c.method === 'is' && c.args[0] === 'submitted_at'),
    ).toBe(true);
  });

  it('lag (#2203): en lagkamerat leverer lagkortet arrangøren står på → ingen leveringsvarsel', async () => {
    const supabase = buildSupabaseMock([
      { data: activeGame({ game_mode: 'greensome_matchplay' }), error: null },
      { data: membership({ team_number: 1 }), error: null },
      { data: { name: 'Anders Berg' }, error: null },
    ]);
    adminMock = buildSupabaseMock([
      { data: [{ user_id: USER_ID }, { user_id: ORG_ID }], error: null },
    ]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID);

    expect(result).toMatchObject({ ok: true, submitted: 2 });
    expect(notified('scorecard_submitted')).toEqual([]);
  });

  it('idempotens (#1453): innsenderen står alt som levert → ingen skriving, ingen varsler', async () => {
    const supabase = buildSupabaseMock([
      { data: activeGame({ game_mode: 'greensome_matchplay' }), error: null },
      {
        data: membership({ submitted_at: '2026-08-06T10:00:00Z', team_number: 1 }),
        error: null,
      },
    ]);

    const result = await submitScorecardCore(
      asClient(supabase),
      GAME_ID,
      USER_ID,
    );

    expect(result).toEqual({ ok: true, alreadySubmitted: true, submitted: 0, alsoDelivered: 0 });
    expect(updateCalls(supabase)).toEqual([]);
    expect(adminMock.__fromCalls).toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
    expect(notifyOrganizerIfAllDeliveredMock).not.toHaveBeenCalled();
    // Cachen bustes likevel, så kortet ikke står stale hos kalleren.
    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
    expect(revalidatePathMock).toHaveBeenCalledWith('/games/game-1');
  });

  it('0 rader oppdatert (dobbelttrykk / to telefoner) → suksess uten varsler', async () => {
    // AGENTS felle 2: PostgREST svarer `error == null` også når UPDATE-en ikke
    // traff noe. Uten rad-tellingen ville hvert re-klikk fyrt varsler på nytt.
    const supabase = buildSupabaseMock([
      { data: activeGame(), error: null },
      { data: membership(), error: null },
      { data: [], error: null }, // UPDATE traff 0 rader
    ]);

    const result = await submitScorecardCore(
      asClient(supabase),
      GAME_ID,
      USER_ID,
    );

    expect(result).toEqual({ ok: true, alreadySubmitted: true, submitted: 0, alsoDelivered: 0 });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(notifyOrganizerIfAllDeliveredMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).toHaveBeenCalledWith('game-game-1', { expire: 0 });
  });

  it('DB-feil på oppdateringen → `db`, ingen varsler, ingen cache-busting', async () => {
    const supabase = buildSupabaseMock([
      { data: activeGame(), error: null },
      { data: membership(), error: null },
      { data: null, error: { message: 'permission denied' } },
    ]);

    const result = await submitScorecardCore(
      asClient(supabase),
      GAME_ID,
      USER_ID,
    );

    expect(result).toEqual({ ok: false, reason: 'db' });
    expect(notifyMock).not.toHaveBeenCalled();
    expect(notifyOrganizerIfAllDeliveredMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
});

describe('submitScorecardCore — levering for flighten (#2200)', () => {
  const OLA = 'ola';
  const PER = 'per';
  const cards = [
    { userId: OLA, name: 'Ola Nordmann', isGuest: false },
    { userId: PER, name: 'Per Gjest', isGuest: true },
  ];

  /** Caller's client for a flight delivery. */
  function flightClient(updated: { user_id: string }[], meOverrides = {}) {
    return buildSupabaseMock([
      { data: activeGame(), error: null },
      { data: membership(meOverrides), error: null },
      { data: updated, error: null }, // the one flight UPDATE
      { data: { name: 'Kari Fører' }, error: null }, // caller's name
    ]);
  }

  function flightUpdate(mock: ReturnType<typeof buildSupabaseMock>) {
    const calls = mock.__fromCalls;
    const at = calls.findIndex((c) => c.method === 'update');
    return {
      patch: calls[at]?.args[0] as Record<string, unknown>,
      userIds: calls.slice(at).find((c) => c.method === 'in' && c.args[0] === 'user_id')
        ?.args[1],
    };
  }

  it('eget kort pluss makkere: én UPDATE, levert av meg', async () => {
    loadCardsMock.mockResolvedValueOnce(cards);
    const supabase = flightClient([{ user_id: USER_ID }, { user_id: OLA }, { user_id: PER }]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, {
      alsoFor: [OLA, PER],
    });

    expect(result).toEqual({ ok: true, alreadySubmitted: false, submitted: 3, alsoDelivered: 2 });
    expect(updateCalls(supabase)).toHaveLength(1);
    const { patch, userIds } = flightUpdate(supabase);
    expect(userIds).toEqual([USER_ID, OLA, PER]);
    expect(patch).toMatchObject({
      submitted_by_user_id: USER_ID,
      rejection_reason: null,
      approved_at: null,
      approved_by_user_id: null,
    });
    expect(
      supabase.__fromCalls.some((c) => c.method === 'is' && c.args[0] === 'withdrawn_at'),
    ).toBe(true);
    expect(loadCardsMock).toHaveBeenCalledWith(GAME_ID, USER_ID, {
      game_mode: 'stableford',
      hole_from: 1,
      hole_to: 18,
      tournament_id: null,
      source_game_id: null,
      is_round_card: false,
    });
  });

  it('submitted_by_user_id står i patchen også for eget kort alene', async () => {
    const supabase = flightClient([{ user_id: USER_ID }]);

    await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID);

    expect(flightUpdate(supabase).patch).toMatchObject({ submitted_by_user_id: USER_ID });
    expect(loadCardsMock).not.toHaveBeenCalled();
  });

  it('eget kort alt levert: bare makkerne leveres', async () => {
    loadCardsMock.mockResolvedValueOnce(cards);
    const supabase = flightClient([{ user_id: OLA }], { submitted_at: '2026-09-27T10:00:00Z' });

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, {
      alsoFor: [OLA],
    });

    expect(result).toEqual({ ok: true, alreadySubmitted: false, submitted: 1, alsoDelivered: 1 });
    expect(flightUpdate(supabase).userIds).toEqual([OLA]);
  });

  it('forfalskede id-er ignoreres og utvider aldri settet', async () => {
    loadCardsMock.mockResolvedValueOnce([cards[0]]);
    const supabase = flightClient([{ user_id: USER_ID }, { user_id: OLA }]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, {
      alsoFor: [OLA, 'annen-flight', USER_ID],
    });

    expect(result).toEqual({ ok: true, alreadySubmitted: false, submitted: 2, alsoDelivered: 1 });
    expect(flightUpdate(supabase).userIds).toEqual([USER_ID, OLA]);
  });

  // #3174: noen kan ha tømt et hull etter at den som leverer, så kortet fullt.
  it('et kort med tomme hull leveres bare når det er godtatt slik', async () => {
    const loaded = [{ ...cards[0], missingHoles: 1 }, { ...cards[1], missingHoles: 2 }];
    const mine = { submitted_at: '2026-09-27T10:00:00Z' };
    const deliver = async (emptyHolesOk?: string[]) => {
      loadCardsMock.mockResolvedValueOnce(loaded);
      const supabase = flightClient([{ user_id: OLA }], mine);
      const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, { alsoFor: [OLA, PER], emptyHolesOk });
      return { result, supabase };
    };
    expect((await deliver()).result).toMatchObject({ ok: true, submitted: 0, alsoDelivered: 0 });
    const one = await deliver([OLA, 'annen-flight']);
    expect(one.result).toMatchObject({ ok: true, submitted: 1, alsoDelivered: 1 });
    expect(flightUpdate(one.supabase).userIds).toEqual([OLA]);
  });

  it('bare forfalskede id-er: vanlig egen levering', async () => {
    loadCardsMock.mockResolvedValueOnce(cards);
    const supabase = flightClient([{ user_id: USER_ID }]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, {
      alsoFor: ['en-fremmed'],
    });

    expect(result).toEqual({ ok: true, alreadySubmitted: false, submitted: 1, alsoDelivered: 0 });
    expect(
      supabase.__fromCalls.some((c) => c.method === 'in' && c.args[0] === 'user_id'),
    ).toBe(false);
  });

  it('kappløp: makkeren leverte selv i mellomtiden → tåles', async () => {
    loadCardsMock.mockResolvedValueOnce([cards[0]]);
    const supabase = flightClient([{ user_id: USER_ID }]);
    adminMock = buildSupabaseMock([], {}, {
      byTable: {
        game_players: [
          { data: [{ user_id: OLA, submitted_at: '2026-09-27T10:01:00Z', withdrawn_at: null }], error: null },
        ],
      },
    });

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, {
      alsoFor: [OLA],
    });

    expect(result).toEqual({ ok: true, alreadySubmitted: false, submitted: 1, alsoDelivered: 0 });
    expect(updateCalls(adminMock)).toEqual([]);
  });

  it('drift: RLS nektet en makker → tilbakestill det som ble satt, svar db, ingen varsler', async () => {
    loadCardsMock.mockResolvedValueOnce([cards[0]]);
    const supabase = flightClient([{ user_id: USER_ID }]);
    adminMock = buildSupabaseMock([], {}, {
      byTable: {
        game_players: [
          { data: [{ user_id: OLA, submitted_at: null, withdrawn_at: null }], error: null },
          { data: [{ user_id: USER_ID }], error: null }, // the revert
        ],
      },
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, {
      alsoFor: [OLA],
    });

    expect(result).toEqual({ ok: false, reason: 'db' });
    const revert = updateCalls(adminMock);
    expect(revert).toHaveLength(1);
    // #2200: the approval goes with the delivery (the service role skips the guard).
    expect(revert[0].args[0]).toEqual({
      submitted_at: null,
      approved_at: null,
      approved_by_user_id: null,
    });
    expect(
      adminMock.__fromCalls.find((c) => c.method === 'in' && c.args[1] !== undefined && (c.args[1] as string[]).includes(USER_ID))?.args,
    ).toEqual(['user_id', [USER_ID]]);
    expect(errorSpy).toHaveBeenCalledWith(
      '[submitScorecard] flight rule drift — reverting',
      expect.anything(),
    );
    expect(notifyMock).not.toHaveBeenCalled();
    expect(revalidateTagMock).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('drift der tilbakestillingen også feiler → db, og feilen logges høyt', async () => {
    loadCardsMock.mockResolvedValueOnce([cards[0]]);
    const supabase = flightClient([{ user_id: USER_ID }]);
    adminMock = buildSupabaseMock([], {}, {
      byTable: {
        game_players: [
          { data: [{ user_id: OLA, submitted_at: null, withdrawn_at: null }], error: null },
          { data: null, error: { message: 'connection reset' } }, // the revert fails
        ],
      },
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, {
      alsoFor: [OLA],
    });

    expect(result).toEqual({ ok: false, reason: 'db' });
    expect(errorSpy).toHaveBeenCalledWith(
      '[submitScorecard] flight drift revert failed',
      expect.objectContaining({
        gameId: GAME_ID,
        error: expect.objectContaining({ message: 'connection reset' }),
      }),
    );
    errorSpy.mockRestore();
  });

  it('drift der tilbakestillingen treffer 0 rader → db, og det logges som feilet (#2223)', async () => {
    // Tilbakestillingen ER kompensasjonen. Uten feil, men uten rader, står
    // flighten halvt levert — like galt som en feil, og skal ikke se angret ut.
    loadCardsMock.mockResolvedValueOnce([cards[0]]);
    const supabase = flightClient([{ user_id: USER_ID }]);
    adminMock = buildSupabaseMock([], {}, {
      byTable: {
        game_players: [
          { data: [{ user_id: OLA, submitted_at: null, withdrawn_at: null }], error: null },
          { data: [], error: null }, // the revert matched nothing
        ],
      },
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, {
      alsoFor: [OLA],
    });

    expect(result).toEqual({ ok: false, reason: 'db' });
    expect(errorSpy).toHaveBeenCalledWith(
      '[submitScorecard] flight drift revert failed',
      expect.objectContaining({ gameId: GAME_ID, writtenIds: [USER_ID], error: null }),
    );
    errorSpy.mockRestore();
  });

  it('lesefeil i kandidat-oppslaget → db, ingenting skrives', async () => {
    loadCardsMock.mockRejectedValueOnce(new Error('boom'));
    const supabase = flightClient([]);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, {
      alsoFor: [OLA],
    });

    expect(result).toEqual({ ok: false, reason: 'db' });
    expect(updateCalls(supabase)).toEqual([]);
    errorSpy.mockRestore();
  });

  it('varsler per levert kort; den som leverte er ikke attestant på makkerens kort', async () => {
    loadCardsMock.mockResolvedValueOnce([cards[0]]);
    const supabase = buildSupabaseMock([
      { data: activeGame({ require_peer_approval: true }), error: null },
      { data: membership(), error: null },
      { data: [{ user_id: USER_ID }, { user_id: OLA }], error: null },
      // The peers query is built before the Promise.all, so it resolves first.
      {
        data: [
          { user_id: USER_ID, flight_number: 1, withdrawn_at: null },
          { user_id: OLA, flight_number: 1, withdrawn_at: null },
          { user_id: 'lise', flight_number: 1, withdrawn_at: null },
        ],
        error: null,
      },
      { data: { name: 'Kari Fører' }, error: null },
    ]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, {
      alsoFor: [OLA],
    });

    expect(result).toEqual({ ok: true, alreadySubmitted: false, submitted: 2, alsoDelivered: 1 });

    const peerCalls = notifyMock.mock.calls
      .map((c) => c[0] as { userId: string; kind: string; payload: Record<string, unknown> })
      .filter((c) => c.kind === 'peer_approval_request');
    // My card: Ola and Lise approve. Ola's card: only Lise — not me, who delivered it.
    expect(peerCalls.filter((c) => c.payload.submitter_name === 'Kari Fører').map((c) => c.userId).sort()).toEqual(['lise', OLA]);
    expect(peerCalls.filter((c) => c.payload.submitter_name === 'Ola Nordmann').map((c) => c.userId)).toEqual(['lise']);

    const organiserCalls = notified('scorecard_submitted');
    expect(organiserCalls.map((c) => c.userId)).toEqual([ORG_ID, ORG_ID]);
    expect(organiserCalls.map((c) => c.payload.player_name)).toEqual(['Kari Fører', 'Ola Nordmann']);
    // #2263: both varsler point at the CARD OWNER, never at the one who
    // delivered it — the inbox checks and groups each card by this id.
    expect(peerCalls.filter((c) => c.payload.submitter_name === 'Ola Nordmann').map((c) => c.payload.submitter_id)).toEqual([OLA]);
    expect(peerCalls.filter((c) => c.payload.submitter_name === 'Kari Fører').map((c) => c.payload.submitter_id)).toEqual([USER_ID, USER_ID]);
    expect(organiserCalls.map((c) => c.payload.player_id)).toEqual([USER_ID, OLA]);
    // One delivery, two cards: «alle har levert» is asked once.
    expect(notifyOrganizerIfAllDeliveredMock).toHaveBeenCalledTimes(1);
  });

  it('arrangøren som er makker, får ikke varsel om sitt eget kort', async () => {
    // Each card is announced as if its owner delivered it, and an owner is never
    // told about their own card. Ola organises the game here.
    loadCardsMock.mockResolvedValueOnce([cards[0]]);
    const supabase = buildSupabaseMock([
      { data: activeGame({ created_by: OLA }), error: null },
      { data: membership(), error: null },
      { data: [{ user_id: USER_ID }, { user_id: OLA }], error: null },
      { data: { name: 'Kari Fører' }, error: null },
    ]);

    await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, { alsoFor: [OLA] });

    // Kari's card: Ola hears about it. Ola's own card: nobody does.
    expect(notified('scorecard_submitted').map((c) => [c.userId, c.payload.player_name])).toEqual([
      [OLA, 'Kari Fører'],
    ]);
  });
});

// #2580 «Hvem sitt utslag»: no card on a team where someone is short goes in.
// The count itself is Type A in teeShots.test.ts; here the wiring.
describe('submitScorecardCore — hvem sitt utslag (#2580)', () => {
  const MATE = 'mate-2';
  const OLA = 'ola';

  function texasGame(withSetting = true) {
    return activeGame({
      game_mode: 'texas_scramble',
      mode_config: {
        kind: 'texas_scramble',
        team_size: 2,
        teams_count: 2,
        team_handicap_pct: 25,
        ...(withSetting ? { min_tee_shots: 3 } : {}),
      },
    });
  }

  it('own card on a team that is short → tee_shots_short, nothing written', async () => {
    const supabase = buildSupabaseMock([
      { data: texasGame(), error: null },
      { data: membership({ team_number: 1 }), error: null },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: [
          { user_id: USER_ID, team_number: 1, withdrawn_at: null },
          { user_id: MATE, team_number: 1, withdrawn_at: null },
        ],
        error: null,
      },
      // Three each are needed; the mate has one.
      {
        data: [1, 2, 3, 4].map((hole) => ({
          team_number: 1,
          hole_number: hole,
          tee_shot_by: hole === 4 ? MATE : USER_ID,
        })),
        error: null,
      },
    ]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID);

    expect(result).toEqual({ ok: false, reason: 'tee_shots_short' });
    expect(updateCalls(supabase)).toEqual([]);
    expect(updateCalls(adminMock)).toEqual([]);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('a flightmate card (alsoFor) on another team that is short → tee_shots_short', async () => {
    loadCardsMock.mockResolvedValueOnce([{ userId: OLA, name: 'Ola Nordmann', isGuest: false }]);
    const supabase = buildSupabaseMock([
      {
        data: activeGame({
          game_mode: 'shamble',
          mode_config: {
            kind: 'shamble',
            team_size: 2,
            teams_count: 2,
            shamble_variant: 'shamble',
            shamble_count: 2,
            shamble_scoring: 'net',
            min_tee_shots: 3,
          },
        }),
        error: null,
      },
      { data: membership({ team_number: 1 }), error: null },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: [
          { user_id: USER_ID, team_number: 1, withdrawn_at: null },
          { user_id: MATE, team_number: 1, withdrawn_at: null },
          { user_id: OLA, team_number: 2, withdrawn_at: null },
          { user_id: 'kari', team_number: 2, withdrawn_at: null },
        ],
        error: null,
      },
      // Team 1 has three each; team 2 has nothing yet.
      {
        data: [1, 2, 3, 4, 5, 6].map((hole) => ({
          team_number: 1,
          hole_number: hole,
          tee_shot_by: hole <= 3 ? USER_ID : MATE,
        })),
        error: null,
      },
    ]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, { alsoFor: [OLA] });

    expect(result).toEqual({ ok: false, reason: 'tee_shots_short' });
    expect(updateCalls(supabase)).toEqual([]);
    expect(
      adminMock.__fromCalls.find((c) => c.table === 'team_tee_shots' && c.method === 'in')?.args,
    ).toEqual(['team_number', [1, 2]]);
  });

  // The check above reads the picks, then the UPDATE runs. A teammate who
  // changes a pick in between leaves the team short, and the base's guard
  // (guard_game_players_tee_shots) refuses with P0001 'tee_shots_short'.
  const TRIGGER_REFUSAL = { code: 'P0001', message: 'tee_shots_short', details: null, hint: null };

  it('team card: the guard refuses the UPDATE → tee_shots_short, not db', async () => {
    const supabase = buildSupabaseMock([
      { data: texasGame(), error: null },
      { data: membership({ team_number: 1 }), error: null },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: [
          { user_id: USER_ID, team_number: 1, withdrawn_at: null },
          { user_id: MATE, team_number: 1, withdrawn_at: null },
        ],
        error: null,
      },
      {
        data: [1, 2, 3, 4, 5, 6].map((hole) => ({
          team_number: 1,
          hole_number: hole,
          tee_shot_by: hole <= 3 ? USER_ID : MATE,
        })),
        error: null,
      },
      { data: null, error: TRIGGER_REFUSAL },
    ]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID);

    expect(result).toEqual({ ok: false, reason: 'tee_shots_short' });
    expect(updateCalls(adminMock)).toHaveLength(1);
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('own card (shamble): the guard refuses the UPDATE → tee_shots_short, not db', async () => {
    const supabase = buildSupabaseMock([
      {
        data: activeGame({
          game_mode: 'shamble',
          mode_config: {
            kind: 'shamble',
            team_size: 2,
            teams_count: 1,
            shamble_variant: 'shamble',
            shamble_count: 2,
            shamble_scoring: 'net',
            min_tee_shots: 3,
          },
        }),
        error: null,
      },
      { data: membership({ team_number: 1 }), error: null },
      { data: null, error: TRIGGER_REFUSAL },
    ]);
    adminMock = buildSupabaseMock([
      {
        data: [
          { user_id: USER_ID, team_number: 1, withdrawn_at: null },
          { user_id: MATE, team_number: 1, withdrawn_at: null },
        ],
        error: null,
      },
      {
        data: [1, 2, 3, 4, 5, 6].map((hole) => ({
          team_number: 1,
          hole_number: hole,
          tee_shot_by: hole <= 3 ? USER_ID : MATE,
        })),
        error: null,
      },
    ]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID);

    expect(result).toEqual({ ok: false, reason: 'tee_shots_short' });
    expect(updateCalls(supabase)).toHaveLength(1);
  });

  it('without the setting, team_tee_shots is never read', async () => {
    const supabase = buildSupabaseMock([
      { data: texasGame(false), error: null },
      { data: membership({ team_number: 1 }), error: null },
      { data: { name: 'Anders Berg' }, error: null },
    ]);
    adminMock = buildSupabaseMock([{ data: [{ user_id: USER_ID }, { user_id: MATE }], error: null }]);

    const result = await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID);

    expect(result).toMatchObject({ ok: true, submitted: 2 });
    expect(adminMock.__fromCalls.some((c) => c.table === 'team_tee_shots')).toBe(false);
  });
});

describe('submitScorecardCore — the guests on a split cup day', () => {
  /** What the app's route sends: nobody is named, and the guests go along. */
  const APP = { alsoFor: [], takeGuests: true };
  const TEE = '2026-08-07T08:00:00Z';
  const hosts = [
    { id: GAME_ID, game_mode: 'best_ball', hole_from: 10, hole_to: 18, scheduled_tee_off_at: TEE, created_at: null },
    { id: 'front', game_mode: 'greensome_matchplay', hole_from: 1, hole_to: 9, scheduled_tee_off_at: TEE, created_at: null },
  ];
  const back9 = activeGame({ game_mode: 'best_ball', hole_from: 10, hole_to: 18, tournament_id: 'cup' });
  const guest = (userId: string) => ({ userId, name: userId, isGuest: true, missingHoles: 0 });
  /** The guests' open cards for 1–9, as the core reads them after the write. */
  const open = (...rows: [string, number][]) => ({ data: rows.map(([user_id, team_number]) => ({ user_id, team_number })), error: null });
  const mine = (submitted_at: string | null = null) => ({ data: [{ game_id: 'front', submitted_at, team_number: 1 }], error: null });
  const caller = (written: string[], own = membership({ team_number: 1 })) =>
    buildSupabaseMock([
      { data: back9, error: null },
      { data: own, error: null },
      { data: written.map((user_id) => ({ user_id })), error: null },
      { data: { name: 'Ola Nordmann' }, error: null },
    ]);
  const filters = (mock: ReturnType<typeof buildSupabaseMock>, column: string) => mock.__fromCalls.filter((c) => c.table === 'game_players' && c.args[0] === column && (c.method === 'in' || c.method === 'eq')).map((c) => [c.method, c.args[1]]);

  it('guests on two teams go with my card, and both teams’ cards for 1–9', async () => {
    loadCardsMock.mockResolvedValueOnce([guest('gjest-1'), guest('gjest-2')]);
    const supabase = caller([USER_ID, 'gjest-1', 'gjest-2']);
    adminMock = buildSupabaseMock([{ data: hosts, error: null }, mine(), open(['gjest-1', 1], ['gjest-2', 2]), { data: [{ user_id: USER_ID }], error: null }]);

    // The app names nobody here; the answer counts the guests all the same.
    await expect(submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, APP)).resolves.toEqual({ ok: true, alreadySubmitted: false, submitted: 3, alsoDelivered: 2 });

    expect(updateCalls(supabase)).toHaveLength(1);
    expect(filters(supabase, 'user_id')).toContainEqual(['in', [USER_ID, 'gjest-1', 'gjest-2']]);
    expect(updateCalls(adminMock)).toHaveLength(1);
    expect(filters(adminMock, 'team_number')).toEqual([['in', [1, 2]]]);
    expect(notified('scorecard_submitted').map((n) => n.payload.player_id)).toEqual([USER_ID, 'gjest-1', 'gjest-2']);
  });

  it('two phones at once: the one that came second takes its own card only', async () => {
    // Both read the guest as open. The first one's write has the guest; the second finds the row delivered.
    loadCardsMock.mockResolvedValueOnce([guest('gjest-2')]);
    const supabase = caller([USER_ID]);
    adminMock = buildSupabaseMock([
      { data: [{ user_id: 'gjest-2', submitted_at: TEE, withdrawn_at: null }], error: null }, // the reread
      { data: hosts, error: null },
      mine(),
      { data: [{ user_id: USER_ID }], error: null },
    ]);

    await expect(submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, APP)).resolves.toEqual({ ok: true, alreadySubmitted: false, submitted: 1, alsoDelivered: 0 });
    // The guest's team on 1–9 belongs to the first phone's delivery.
    expect(filters(adminMock, 'team_number')).toEqual([['eq', 1]]);
    expect(filters(adminMock, 'user_id').filter(([method]) => method === 'in')).toEqual([['in', ['gjest-2']]]); // the reread alone
    expect(notified('scorecard_submitted').map((n) => n.payload.player_id)).toEqual([USER_ID]);
  });

  it('my card is in from before → the guest’s goes, and only that team’s on 1–9', async () => {
    loadCardsMock.mockResolvedValueOnce([guest('gjest-2')]);
    const supabase = caller(['gjest-2'], membership({ team_number: 1, submitted_at: TEE }));
    adminMock = buildSupabaseMock([{ data: hosts, error: null }, mine(TEE), open(['gjest-2', 2]), { data: [{ user_id: 'gjest-2' }], error: null }]);

    await expect(submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, APP)).resolves.toMatchObject({ ok: true, submitted: 1, alsoDelivered: 1 });
    expect(filters(adminMock, 'team_number')).toEqual([['eq', 2]]);
  });

  it('my card for 1–9 was opened again → the guest’s delivery leaves it open', async () => {
    loadCardsMock.mockResolvedValueOnce([guest('gjest-2')]);
    const supabase = caller(['gjest-2'], membership({ team_number: 1, submitted_at: TEE }));
    adminMock = buildSupabaseMock([{ data: hosts, error: null }, mine(), open(['gjest-2', 2]), { data: [{ user_id: 'gjest-2' }], error: null }]);

    await submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, APP);
    expect(filters(adminMock, 'team_number')).toEqual([['eq', 2]]);
  });

  it.each([
    ['not delivered', null],
    ['delivered', TEE],
  ])('holes 1–9 are over, my card there %s → nothing is written there', async (_name, submittedAt) => {
    loadCardsMock.mockResolvedValueOnce([guest('gjest-2')]);
    const supabase = caller([USER_ID, 'gjest-2']);
    adminMock = buildSupabaseMock([{ data: hosts.map((h) => (h.id === 'front' ? { ...h, status: 'finished' } : h)), error: null }, mine(submittedAt)]);

    await expect(submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, APP)).resolves.toMatchObject({ ok: true, submitted: 2 });
    expect(updateCalls(adminMock)).toEqual([]);
  });

  it('the page named one of two guests → only that one goes', async () => {
    // Another phone entered the last stroke of gjest-2 after the page was opened.
    loadCardsMock.mockResolvedValueOnce([guest('gjest-1'), guest('gjest-2')]);
    const supabase = caller([USER_ID, 'gjest-1']);
    adminMock = buildSupabaseMock([{ data: hosts, error: null }, mine(), open(['gjest-1', 1]), { data: [{ user_id: USER_ID }], error: null }]);

    await expect(submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, { alsoFor: ['gjest-1'] })).resolves.toMatchObject({ submitted: 2, alsoDelivered: 1 });
    expect(filters(supabase, 'user_id')).toContainEqual(['in', [USER_ID, 'gjest-1']]);
  });

  it('the page named nobody → my own card goes alone, and the guests are not read', async () => {
    const supabase = caller([USER_ID]);
    adminMock = buildSupabaseMock([{ data: hosts, error: null }, mine(), { data: [{ user_id: USER_ID }], error: null }]);

    await expect(submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, { alsoFor: [] })).resolves.toMatchObject({ submitted: 1, alsoDelivered: 0 });
    expect(loadCardsMock).not.toHaveBeenCalled();
  });

  it('the write on 1–9 fails → every card on 10–18 is taken back, and nobody is told', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    loadCardsMock.mockResolvedValueOnce([guest('gjest-2')]);
    const supabase = caller([USER_ID, 'gjest-2']);
    adminMock = buildSupabaseMock([
      { data: hosts, error: null },
      mine(),
      open(['gjest-2', 2]),
      { data: null, error: { message: 'nede' } },
      { data: [{ user_id: USER_ID }, { user_id: 'gjest-2' }], error: null },
    ]);

    await expect(submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, APP)).resolves.toEqual({ ok: false, reason: 'db' });
    expect(updateCalls(adminMock).map((c) => (c.args[0] as { submitted_at: unknown }).submitted_at)).toEqual([expect.any(String), null]);
    expect(filters(adminMock, 'user_id')).toContainEqual(['in', [USER_ID, 'gjest-2']]);
    expect(notifyMock).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('the guests could not be read → my own card goes as before', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    loadCardsMock.mockRejectedValueOnce(new Error('nede'));
    const supabase = caller([USER_ID]);
    adminMock = buildSupabaseMock([{ data: hosts, error: null }, mine(), { data: [{ user_id: USER_ID }], error: null }]);

    await expect(submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, APP)).resolves.toMatchObject({ ok: true, submitted: 1 });
    log.mockRestore();
  });

  it('the page named the guests, and they could not be read → db, nothing is written', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    loadCardsMock.mockRejectedValueOnce(new Error('nede'));
    const supabase = caller([USER_ID]);

    await expect(submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, { alsoFor: ['gjest-2'] })).resolves.toEqual({ ok: false, reason: 'db' });
    expect(updateCalls(supabase)).toEqual([]);
    log.mockRestore();
  });

  it('any other game: nobody goes along unasked', async () => {
    loadCardsMock.mockResolvedValueOnce([guest('gjest-2')]);
    const supabase = buildSupabaseMock([
      { data: activeGame(), error: null },
      { data: membership(), error: null },
      { data: [{ user_id: USER_ID }], error: null },
      { data: { name: 'Ola Nordmann' }, error: null },
    ]);
    await expect(submitScorecardCore(asClient(supabase), GAME_ID, USER_ID, APP)).resolves.toMatchObject({ submitted: 1, alsoDelivered: 0 });
    expect(loadCardsMock).not.toHaveBeenCalled();
    loadCardsMock.mockReset().mockResolvedValue([]);
  });
});
