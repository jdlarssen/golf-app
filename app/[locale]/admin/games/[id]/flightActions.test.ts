import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import {
  buildSupabaseMock,
  makeLocaleRedirectMock,
  RedirectError,
} from '@/tests/serverActionMocks';
import {
  FLIGHT_PLAYER_SELECT,
  FLIGHT_PLAYER_ORDER,
} from './flightPlayerColumns';

/**
 * Unit-tester for flightActions (#543).
 *
 * Dekker tre actions:
 *   - suggestFlightAssignment: authz-reject, happy-path (foreslår og skriver),
 *     compensation when a write fails midway (#2289)
 *   - setPlayerFlight: kapasitets-reject (flight_full), happy-path, the
 *     after-count guard (#2289)
 *   - toggleSignupsClosed: happy-path (steng + gjenåpne), lands on the signups
 *     page (#2288)
 *
 * The two flight actions answer on the Startlista page (#2289); the team
 * actions still answer on the game page.
 *
 * Spørsmålsrekkefølge per action (serverMock → adminMock FIFO):
 *
 * suggestFlightAssignment:
 *   serverMock[0]: auth.getUser
 *   serverMock[1]: users.select(is_admin, email, name).eq.single        (loadRole)
 *   serverMock[2]: games.select(created_by).eq.maybeSingle              (creator-sjekk)
 *   adminMock[0]:  games.select(id, status, game_mode, mode_config).eq.maybeSingle
 *   adminMock[1]:  game_players.select(...).eq.order.order.returns
 *   adminMock[2…]: game_players.update({flight_number}).eq.eq.select (én per aktiv spiller)
 *   then, if a write failed: game_players.update(previous).eq.eq.select per
 *   row already written (compensation, #2289)
 *
 * setPlayerFlight:
 *   serverMock[0..2]: samme som over
 *   adminMock[0]: games.select(id, status, game_mode, mode_config).eq.maybeSingle
 *   adminMock[1]: game_players.select(...).eq.order.order.returns  (vakta, #2290)
 *   adminMock[2]: game_players.select({count}).eq.eq.neq.is    (kapasitetssjekk)
 *   adminMock[3]: game_players.update({flight_number}).eq.eq.select
 *   adminMock[4]: game_players.select({count}).eq.eq.is        (after-count, #2289)
 *   adminMock[5]: game_players.update({flight_number: previous}).eq.eq.select (revert)
 *
 * toggleSignupsClosed (admin):
 *   serverMock[0..1]: auth.getUser + users (isAdmin=true → ingen creator-sjekk)
 *   adminMock[0]: games.select(id, status, registration_mode, group_id).eq.maybeSingle
 *   adminMock[1]: games.update({signups_closed_at}).eq.select
 */

const redirectMock = makeLocaleRedirectMock();
vi.mock('@/i18n/navigation', () => ({
  redirect: (arg: { href: string; locale?: string } | string) =>
    redirectMock(arg),
}));
// lib/admin/auth.ts (shared auth gate, out of i18n scope) still redirects via
// next/navigation — route it to the same spy so auth-gate assertions hold.
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'no',
}));

const revalidatePathMock = vi.fn();
const revalidateTagMock = vi.fn();
vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
  revalidateTag: (...args: unknown[]) => revalidateTagMock(...args),
}));

let serverMock: ReturnType<typeof buildSupabaseMock>;
let adminMock: ReturnType<typeof buildSupabaseMock>;

vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => serverMock,
}));

// #2482: the waiting list's promotion has its own suite; here only that
// reopening the signup asks for it and closing does not.
const promoteWaitlistMock = vi.fn(async (..._args: unknown[]) => [] as string[]);
vi.mock('@/lib/games/promoteWaitlist', () => ({
  promoteWaitlist: (...args: unknown[]) => promoteWaitlistMock(...args),
}));

vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => adminMock,
}));

// #2451: the start-time varsel has its own suite (notifyTeeTimeChanged.test.ts);
// here only that each organiser path reads the round before its write and
// hands that reading on after a successful one. Mocked so the admin client's
// FIFO queue stays the action's own.
const TEE_TIMES_BEFORE = { name: 'snapshot' };
const readTeeTimeSnapshotMock = vi.fn(async (..._args: unknown[]) => TEE_TIMES_BEFORE);
const notifyTeeTimeChangedMock = vi.fn(async (..._args: unknown[]) => ({ notified: [] }));
vi.mock('@/lib/notifications/notifyTeeTimeChanged', () => ({
  readTeeTimeSnapshot: (...args: unknown[]) => readTeeTimeSnapshotMock(...args),
  notifyTeeTimeChanged: (...args: unknown[]) => notifyTeeTimeChangedMock(...args),
}));

const GAME_ID = 'game-1111-1111-1111-111111111111';
const USER_ID = 'user-2222-2222-2222-222222222222';
/** Where the flight actions answer (#2289). */
const STARTLISTA = `/admin/games/${GAME_ID}/startlista`;

/** Sett opp serverMock: autentisert admin-bruker (ingen creator-sjekk). */
function authedAdmin(): void {
  serverMock = buildSupabaseMock([
    { data: { is_admin: true, email: 'admin@example.com', name: 'Admin' }, error: null },
  ]);
  (serverMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: { id: USER_ID, email: 'admin@example.com' } },
  });
}

/** Sett opp serverMock: uautentisert. */
function unauthed(): void {
  serverMock = buildSupabaseMock([]);
  (serverMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: null },
  });
}

/** Sett opp serverMock: autentisert, men ikke admin og ikke game-creator. */
function authedNonCreator(): void {
  serverMock = buildSupabaseMock([
    { data: { is_admin: false, email: 'player@example.com', name: 'Spiller' }, error: null },
    { data: { created_by: 'someone-else' }, error: null },
  ]);
  (serverMock.auth.getUser as ReturnType<typeof vi.fn>).mockResolvedValue({
    data: { user: { id: USER_ID, email: 'player@example.com' } },
  });
}

function lastRedirect(): string | undefined {
  const arg = redirectMock.mock.calls.at(-1)?.[0];
  if (!arg) return undefined;
  return typeof arg === 'string' ? arg : arg.href;
}

beforeEach(() => {
  vi.clearAllMocks();
  serverMock = buildSupabaseMock([]);
  adminMock = buildSupabaseMock([]);
});

/** Console spies a test silenced; restored after every test, also a failing one. */
const consoleSpies: MockInstance[] = [];
function silence(method: 'error' | 'warn'): MockInstance {
  const spy = vi.spyOn(console, method).mockImplementation(() => {});
  consoleSpies.push(spy);
  return spy;
}
afterEach(() => {
  for (const spy of consoleSpies.splice(0)) spy.mockRestore();
});

/** A count-only read (`select('user_id', { count: 'exact', head: true })`). */
function countResult(count: number | null, error: { message: string } | null = null) {
  return { data: null, error, count } as { data: null; error: null; count: number };
}

/** Five active solo players in signup order; `flights[i]` is player i's flight. */
function fivePlayers(flights: (number | null)[] = []) {
  return Array.from({ length: 5 }, (_, i) => ({
    user_id: `u${i + 1}`,
    flight_number: flights[i] ?? null,
    withdrawn_at: null,
    accepted_at: `2026-01-0${i + 1}T00:00:00Z`,
  }));
}

/** The filters on the last UPDATE: the write-back only lands on our own value (#2289). */
function lastUpdateFilters(mock: ReturnType<typeof buildSupabaseMock>): unknown[][] {
  const calls = mock.__fromCalls;
  const at = calls.map((c) => c.method).lastIndexOf('update');
  const end = calls.findIndex((c, i) => i > at && c.method === 'select');
  return calls.slice(at + 1, end).map((c) => [c.method, ...c.args]);
}

/** Planlagt Texas scramble med fire per lag (#2290). */
const TEXAS_GAME = {
  id: GAME_ID,
  status: 'scheduled',
  game_mode: 'texas_scramble',
  mode_config: { kind: 'texas_scramble', team_size: 4 },
};

/** Tre lag à fire, flight = lag, i påmeldingsrekkefølge. */
function texasRoster() {
  return Array.from({ length: 12 }, (_, i) => ({
    user_id: `u${i + 1}`,
    team_number: Math.floor(i / 4) + 1,
    flight_number: Math.floor(i / 4) + 1,
    withdrawn_at: null,
    accepted_at: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
  }));
}

/** Planlagt solo-stableford (team_size 1). */
const SOLO_STABLEFORD_GAME = {
  id: GAME_ID,
  status: 'scheduled',
  game_mode: 'stableford',
  mode_config: { kind: 'stableford', team_size: 1 },
};

/** Åtte solo-spillere uten flight. */
function soloRoster() {
  return Array.from({ length: 8 }, (_, i) => ({
    user_id: i === 0 ? 'target-user' : `u${i + 1}`,
    flight_number: null,
    withdrawn_at: null,
    accepted_at: `2026-01-0${i + 1}T00:00:00Z`,
  }));
}

// ─── suggestFlightAssignment ────────────────────────────────────────────────

describe('suggestFlightAssignment', () => {
  it('uautentisert → redirect til /login', async () => {
    unauthed();

    const { suggestFlightAssignment } = await import('./flightActions');
    await expect(suggestFlightAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/login');
  });

  it('ikke-admin og ikke-oppretter → redirect til /', async () => {
    authedNonCreator();

    const { suggestFlightAssignment } = await import('./flightActions');
    await expect(suggestFlightAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/');
  });

  it('happy path: admin foreslår inndeling → skriver flight_number per spiller og redirect til ?status=flight_suggested', async () => {
    authedAdmin();

    // 5 aktive spillere: 4 → flight 1, 1 → flight 2
    const players = fivePlayers();

    adminMock = buildSupabaseMock([
      { data: { id: GAME_ID, status: 'scheduled', game_mode: 'skins' }, error: null }, // games
      { data: players, error: null }, // game_players
      { data: [{ user_id: 'u1' }], error: null }, // update u1
      { data: [{ user_id: 'u2' }], error: null }, // update u2
      { data: [{ user_id: 'u3' }], error: null }, // update u3
      { data: [{ user_id: 'u4' }], error: null }, // update u4
      { data: [{ user_id: 'u5' }], error: null }, // update u5
    ]);

    const { suggestFlightAssignment } = await import('./flightActions');
    await expect(suggestFlightAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?status=flight_suggested`);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  // Writes before the failing one are already saved, so they are written
  // back (#2289), and the cache is expired before the error redirect: a page
  // view between the partial write and the write-back may have cached the
  // half-done split.
  it.each([
    { failingWrite: 1, cacheExpired: false },
    { failingWrite: 2, cacheExpired: true },
  ])('0-rad-skriving nr. $failingWrite rapporteres som feil, cache tømt: $cacheExpired (#2293)', async ({ failingWrite, cacheExpired }) => {
    authedAdmin();

    const players = fivePlayers([3]);

    adminMock = buildSupabaseMock([
      { data: { id: GAME_ID, status: 'scheduled', game_mode: 'skins' }, error: null },
      { data: players, error: null },
      ...(failingWrite === 2 ? [{ data: [{ user_id: 'u1' }], error: null }] : []),
      { data: [], error: null }, // this update hits 0 rows
      ...(failingWrite === 2 ? [{ data: [{ user_id: 'u1' }], error: null }] : []), // write-back of u1
    ]);

    const { suggestFlightAssignment } = await import('./flightActions');
    await expect(suggestFlightAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=db_players`);
    expect(revalidateTagMock.mock.calls.length > 0).toBe(cacheExpired);
    // u1 goes back to the flight it had before the split; nothing to undo
    // when the first write failed.
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update').map((c) => c.args[0]);
    expect(updates).toEqual(
      failingWrite === 2
        ? [{ flight_number: 1 }, { flight_number: 1 }, { flight_number: 3 }]
        : [{ flight_number: 1 }],
    );
  });

  it('tilbakeskrivingen feiler også → svaret er fortsatt db_players, og cachen er tømt (#2289)', async () => {
    authedAdmin();

    const players = fivePlayers();
    const errorSpy = silence('error');

    adminMock = buildSupabaseMock([
      { data: { id: GAME_ID, status: 'scheduled', game_mode: 'skins' }, error: null },
      { data: players, error: null },
      { data: [{ user_id: 'u1' }], error: null },
      { data: [], error: null }, // u2 hits 0 rows
      { data: null, error: { message: 'boom' } }, // write-back of u1 fails
    ]);

    const { suggestFlightAssignment } = await import('./flightActions');
    await expect(suggestFlightAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=db_players`);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
    expect(errorSpy).toHaveBeenCalledWith('[suggestFlightAssignment] revert failed', expect.anything());
  });

  it('Texas med tre lag à fire → ingen ny inndeling, redirect til detaljsiden (#2290)', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: TEXAS_GAME, error: null },
      { data: texasRoster(), error: null },
    ]);

    const { suggestFlightAssignment } = await import('./flightActions');
    await expect(suggestFlightAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    // The Startlista page sends a game without a Startlista on to the game.
    expect(lastRedirect()).toBe(STARTLISTA);
    expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
  });
});

// ─── kolonne-lockstep mot game_players (#1685) ───────────────────────────────

/**
 * #1669 sorterte på `created_at` — en kolonne `game_players` ikke har — og
 * «Foreslå inndeling» feilet med 42703 i prod. Stubben over godtar enhver
 * streng, så testene var grønne hele veien. Kolonnenavnene bor nå i
 * `flightPlayerColumns.ts` og er typesjekket mot `Database`-raden (tsc er
 * første gate). Denne testen er den andre: den binder spørringen til
 * konstantene, så en framtidig litteral rett i `.select()`/`.order()` blir rød
 * i vitest og ikke bare når noen husker å se på typene. Samme lockstep-mønster
 * som `lib/loops/prCard.test.ts:158-169`.
 */
describe('fetchFlightPlayers — kolonne-lockstep', () => {
  it('leser og sorterer kun kolonner som finnes på game_players', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: { id: GAME_ID, status: 'scheduled', game_mode: 'skins' }, error: null },
      { data: [], error: null }, // game_players — tomt roster holder for å fange argumentene
    ]);

    const { suggestFlightAssignment } = await import('./flightActions');
    await expect(suggestFlightAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);

    const playerRead = adminMock.__fromCalls.find(
      (c) => c.table === 'game_players' && c.method === 'select',
    );
    expect(playerRead?.args[0]).toBe(FLIGHT_PLAYER_SELECT.join(', '));

    const orderCols = adminMock.__fromCalls
      .filter((c) => c.table === 'game_players' && c.method === 'order')
      .map((c) => c.args[0]);
    expect(orderCols.length).toBeGreaterThan(0);
    for (const col of orderCols) {
      expect(FLIGHT_PLAYER_ORDER).toContain(col);
    }
  });
});

// ─── setPlayerFlight ─────────────────────────────────────────────────────────

describe('setPlayerFlight', () => {
  it('kapasitetsgrense nådd (4 i target-flight) → redirect til ?error=flight_full', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: SOLO_STABLEFORD_GAME, error: null }, // games
      { data: soloRoster(), error: null }, // game_players (vakta)
      countResult(4), // count = 4 (full)
    ]);

    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, 'target-user', 1)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=flight_full`);
  });

  it('happy path: admin setter spiller til ny flight → redirect til ?status=flight_updated&flight=2', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: SOLO_STABLEFORD_GAME, error: null }, // games
      { data: soloRoster(), error: null }, // game_players (vakta)
      countResult(2), // count = 2 (har plass)
      { data: [{ user_id: 'target-user' }], error: null }, // update
      countResult(3), // after-count = 3
    ]);

    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(RedirectError);
    // The flight in the URL lets the page put focus on it (#2289).
    expect(lastRedirect()).toBe(`${STARTLISTA}?status=flight_updated&flight=2`);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates.map((c) => c.args[0])).toEqual([{ flight_number: 2 }]);
  });

  // Two organisers moving into a flight of three at the same time both pass
  // the count before the write. The count after it catches the loser (#2289).
  it.each([
    { name: 'flighten ble overfull', afterCount: countResult(5), error: 'flight_full' },
    { name: 'etter-tellingen feilet', afterCount: countResult(null, { message: 'boom' }), error: 'db_roster' },
  ])('$name → forrige flight skrives tilbake, cachen er tømt, ?error=$error', async ({ afterCount, error }) => {
    authedAdmin();
    silence('error');
    const roster = soloRoster().map((p) => (p.user_id === 'target-user' ? { ...p, flight_number: 1 } : p));

    adminMock = buildSupabaseMock([
      { data: SOLO_STABLEFORD_GAME, error: null }, // games
      { data: roster, error: null }, // game_players (vakta)
      countResult(3), // before-count = 3
      { data: [{ user_id: 'target-user' }], error: null }, // update
      afterCount,
      { data: [{ user_id: 'target-user' }], error: null }, // revert
    ]);

    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=${error}`);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates.map((c) => c.args[0])).toEqual([{ flight_number: 2 }, { flight_number: 1 }]);
    // Only while the row still holds our flight: a newer move is never undone.
    expect(lastUpdateFilters(adminMock)).toContainEqual(['eq', 'flight_number', 2]);
  });

  it('etter-tellingen gir nøyaktig fire → flyttet, én skriving, ingen tilbakeskriving', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: SOLO_STABLEFORD_GAME, error: null }, // games
      { data: soloRoster(), error: null }, // game_players (vakta)
      countResult(3), // before-count = 3
      { data: [{ user_id: 'target-user' }], error: null }, // update
      countResult(4), // after-count = 4: full, not over
    ]);

    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?status=flight_updated&flight=2`);
    expect(adminMock.__fromCalls.filter((c) => c.method === 'update')).toHaveLength(1);
  });

  it('tilbakeskrivingen treffer 0 rader (allerede flyttet) → logges, svaret står', async () => {
    authedAdmin();
    const warnSpy = silence('warn');

    adminMock = buildSupabaseMock([
      { data: SOLO_STABLEFORD_GAME, error: null },
      { data: soloRoster(), error: null },
      countResult(3),
      { data: [{ user_id: 'target-user' }], error: null },
      countResult(5),
      { data: [], error: null }, // the row no longer holds flight 2
    ]);

    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=flight_full`);
    expect(warnSpy).toHaveBeenCalledWith(
      '[setPlayerFlight] revert skipped: the row was already moved',
      expect.anything(),
    );
  });

  it.each([
    { name: 'spilleren er ikke i spillet', roster: soloRoster(), userId: 'finnes-ikke' },
    {
      name: 'spilleren er trukket',
      roster: soloRoster().map((p) =>
        p.user_id === 'target-user' ? { ...p, withdrawn_at: '2026-01-10T00:00:00Z' } : p,
      ),
      userId: 'target-user',
    },
  ])('$name → ?error=player_missing, ingen skriving', async ({ roster, userId }) => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: SOLO_STABLEFORD_GAME, error: null },
      { data: roster, error: null },
    ]);

    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, userId, 2)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=player_missing`);
    expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
  });

  // Eight active players: the Startlista offers flights 1–3 (offeredFlightNumbers).
  it.each([4, 40])('flight %i, som Startlista ikke tilbyr → ?error=bad_flight, ingen skriving', async (flight) => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: SOLO_STABLEFORD_GAME, error: null },
      { data: soloRoster(), error: null },
    ]);

    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, 'target-user', flight)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=bad_flight`);
    expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
  });

  it('0-rad-skriving rapporteres som feil, ikke suksess (#2293)', async () => {
    // The player was removed in another tab: the row is gone and the UPDATE
    // matches nothing. PostgREST answers that with error null.
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: SOLO_STABLEFORD_GAME, error: null }, // games
      { data: soloRoster(), error: null }, // game_players (vakta)
      countResult(2),
      { data: [], error: null }, // update traff 0 rader
    ]);

    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=db_players`);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('Texas med tre lag à fire → ingen skriving, redirect til detaljsiden (#2290)', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: TEXAS_GAME, error: null },
      { data: texasRoster(), error: null },
    ]);

    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, 'u1', 2)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(STARTLISTA);
    expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
  });
});

// ─── suggestTeamAssignment (#1669) ───────────────────────────────────────────

/**
 * Kø-rekkefølge for lag-actionene:
 *
 * suggestTeamAssignment:
 *   adminMock[0]:  games.select(id, status, game_mode, mode_config).eq.maybeSingle
 *   adminMock[1]:  game_players.select(...).eq.order.order.returns
 *   adminMock[2…]: game_players.update({team_number, flight_number}).eq.eq.select
 *   then, if a write failed: the write-back per row already written (#2289)
 *
 * setPlayerTeam:
 *   adminMock[0]: games.select(id, status, game_mode, mode_config).eq.maybeSingle
 *   adminMock[1]: game_players.select(...).eq.order.order.returns  (hele rosteret, #2290)
 *   adminMock[2]: game_players.select({count}).eq.eq.neq.is  (kapasitetssjekk)
 *   adminMock[3]: game_players.update({...}).eq.eq.select
 *   adminMock[4]: game_players.select({count}).eq.eq.is      (after-count, #2289)
 *   adminMock[5]: game_players.update(previous).eq.eq.select (revert)
 */
const BEST_BALL_GAME = {
  id: GAME_ID,
  status: 'scheduled',
  game_mode: 'best_ball',
  mode_config: { kind: 'best_ball', team_size: 2 },
};

/** En rad slik `fetchTeamPlayers` leser den. */
function teamRow(user_id: string, team_number: number | null, flight_number: number | null) {
  return { user_id, team_number, flight_number, withdrawn_at: null };
}

describe('suggestTeamAssignment', () => {
  it('uautentisert → redirect til /login', async () => {
    unauthed();

    const { suggestTeamAssignment } = await import('./flightActions');
    await expect(suggestTeamAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/login');
  });

  it('ikke-admin og ikke-oppretter → redirect til /', async () => {
    authedNonCreator();

    const { suggestTeamAssignment } = await import('./flightActions');
    await expect(suggestTeamAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe('/');
  });

  it('happy path: fire uten lag → to lag skrives, redirect til ?status=team_suggested', async () => {
    authedAdmin();

    const players = Array.from({ length: 4 }, (_, i) => ({
      user_id: `u${i + 1}`,
      team_number: null,
      flight_number: null,
      withdrawn_at: null,
    }));

    adminMock = buildSupabaseMock([
      { data: BEST_BALL_GAME, error: null },
      { data: players, error: null },
      { data: [{ user_id: 'u1' }], error: null },
      { data: [{ user_id: 'u2' }], error: null },
      { data: [{ user_id: 'u3' }], error: null },
      { data: [{ user_id: 'u4' }], error: null },
    ]);

    const { suggestTeamAssignment } = await import('./flightActions');
    await expect(suggestTeamAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?status=team_suggested`);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });

    // Lag OG flight må skrives sammen — CHECK-en krever begge.
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates.map((c) => c.args[0])).toEqual([
      { team_number: 1, flight_number: 1 },
      { team_number: 1, flight_number: 1 },
      { team_number: 2, flight_number: 2 },
      { team_number: 2, flight_number: 2 },
    ]);
  });

  it.each([
    { failingWrite: 1, cacheExpired: false },
    { failingWrite: 2, cacheExpired: true },
  ])('0-rad-skriving nr. $failingWrite rapporteres som feil, cache tømt: $cacheExpired', async ({ failingWrite, cacheExpired }) => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: BEST_BALL_GAME, error: null },
      {
        // u1 has a flight from before (no team: «Foreslå lag» only places
        // players without one), so the write-back has real values to restore.
        data: [
          { user_id: 'u1', team_number: null, flight_number: 2, withdrawn_at: null },
          { user_id: 'u2', team_number: null, flight_number: null, withdrawn_at: null },
        ],
        error: null,
      },
      ...(failingWrite === 2 ? [{ data: [{ user_id: 'u1' }], error: null }] : []),
      { data: [], error: null }, // this update hits 0 rows
      ...(failingWrite === 2 ? [{ data: [{ user_id: 'u1' }], error: null }] : []), // write-back of u1
    ]);

    const { suggestTeamAssignment } = await import('./flightActions');
    await expect(suggestTeamAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=db_players`);
    expect(revalidateTagMock.mock.calls.length > 0).toBe(cacheExpired);
    // u1 gets back exactly the team and flight it had (#2289): no team, flight
    // 2. Both columns, so the CHECK holds. The split kept u1's flight 2.
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update').map((c) => c.args[0]);
    expect(updates).toEqual(
      failingWrite === 2
        ? [
            { team_number: 1, flight_number: 2 },
            { team_number: 1, flight_number: 2 },
            { team_number: null, flight_number: 2 },
          ]
        : [{ team_number: 1, flight_number: 2 }],
    );
  });

  it('solo-format → no-op-redirect uten skriving', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      {
        data: {
          id: GAME_ID,
          status: 'scheduled',
          game_mode: 'skins',
          mode_config: { kind: 'skins', team_size: 1 },
        },
        error: null,
      },
    ]);

    const { suggestTeamAssignment } = await import('./flightActions');
    await expect(suggestTeamAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}`);
    expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
  });

  it('ferdig spill → redirect til ?error=not_active', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: { ...BEST_BALL_GAME, status: 'finished' }, error: null },
    ]);

    const { suggestTeamAssignment } = await import('./flightActions');
    await expect(suggestTeamAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=not_active`);
  });
});

// ─── setPlayerTeam (#1669) ───────────────────────────────────────────────────

describe('setPlayerTeam', () => {
  it('lagnummer under 1 → redirect til ?error=bad_team', async () => {
    authedAdmin();

    const { setPlayerTeam } = await import('./flightActions');
    await expect(setPlayerTeam(GAME_ID, 'target-user', 0)).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=bad_team`);
  });

  // #3174: Per moves Ola to the other side on a round two matches read.
  it.each([
    ['runden to matcher leser', { tournament_id: 'cup' }, [{ data: [{ id: 'match' }], error: null }], 'cup_roster_locked'],
    ['en match som leser runden', { tournament_id: 'cup', source_game_id: 'host' }, [], 'cup_roster_locked'],
    ['en runde der matchene ikke lar seg lese', { tournament_id: 'cup' }, [{ data: null, error: { message: 'timeout' } }], 'db_game'],
  ])('%s: nei, og raden er uendret', async (_what, links, reads, error) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { setPlayerTeam, suggestTeamAssignment } = await import('./flightActions');
    for (const move of [() => setPlayerTeam(GAME_ID, 'ola', 2), () => suggestTeamAssignment(GAME_ID)]) {
      authedAdmin();
      adminMock = buildSupabaseMock([{ data: { ...BEST_BALL_GAME, ...links }, error: null }, ...reads]);
      await expect(move()).rejects.toBeInstanceOf(RedirectError);
      expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=${error}`);
      expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
    }
    expect(adminMock.__fromCalls.find((c) => c.method === 'select')!.args[0]).toMatch(/tournament_id, is_round_card, source_game_id/);
  });

  it('laget er fullt (team_size 2) → redirect til ?error=team_full', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: BEST_BALL_GAME, error: null },
      { data: [teamRow('target-user', null, null)], error: null },
      countResult(2),
    ]);

    const { setPlayerTeam } = await import('./flightActions');
    await expect(setPlayerTeam(GAME_ID, 'target-user', 1)).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=team_full`);
  });

  it('happy path: spiller uten flight får flight = lag', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: BEST_BALL_GAME, error: null },
      { data: [teamRow('target-user', null, null)], error: null },
      countResult(1),
      { data: [{ user_id: 'target-user' }], error: null },
      countResult(2), // after-count
    ]);

    const { setPlayerTeam } = await import('./flightActions');
    await expect(setPlayerTeam(GAME_ID, 'target-user', 3)).rejects.toBeInstanceOf(
      RedirectError,
    );
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?status=team_updated`);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });

    const update = adminMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.args[0]).toEqual({ team_number: 3, flight_number: 3 });
  });

  it('spiller med flight fra før beholder flighten sin', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: BEST_BALL_GAME, error: null },
      { data: [teamRow('target-user', null, 7)], error: null },
      countResult(0),
      { data: [{ user_id: 'target-user' }], error: null },
      countResult(1), // after-count
    ]);

    const { setPlayerTeam } = await import('./flightActions');
    await expect(setPlayerTeam(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(
      RedirectError,
    );
    const update = adminMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.args[0]).toEqual({ team_number: 2, flight_number: 7 });
  });

  it('Texas: spiller i lag 1/flight 1 flyttes til lag 2 → flighten følger laget (#2290)', async () => {
    authedAdmin();

    // Lag 2 har én ledig plass (u8 er ikke påmeldt), så byttet får plass.
    adminMock = buildSupabaseMock([
      { data: TEXAS_GAME, error: null },
      { data: texasRoster().filter((p) => p.user_id !== 'u8'), error: null },
      countResult(3),
      { data: [{ user_id: 'u1' }], error: null },
      countResult(4), // after-count
    ]);

    const { setPlayerTeam } = await import('./flightActions');
    await expect(setPlayerTeam(GAME_ID, 'u1', 2)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?status=team_updated`);
    const update = adminMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.args[0]).toEqual({ team_number: 2, flight_number: 2 });
  });

  it('best ball: til et lag der partneren har flight 1 → flight 1 (#2290)', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: BEST_BALL_GAME, error: null },
      {
        data: [
          teamRow('target-user', 3, 3),
          teamRow('partner', 2, 1),
          teamRow('annen', 1, 1),
          teamRow('fjerde', 1, 1),
        ],
        error: null,
      },
      countResult(1),
      { data: [{ user_id: 'target-user' }], error: null },
      countResult(2), // after-count
    ]);

    const { setPlayerTeam } = await import('./flightActions');
    await expect(setPlayerTeam(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(
      RedirectError,
    );
    const update = adminMock.__fromCalls.find((c) => c.method === 'update');
    expect(update?.args[0]).toEqual({ team_number: 2, flight_number: 1 });
  });

  // Same race as setPlayerFlight (#2289): the count after the write catches
  // the loser, who gets the team and the flight they had back.
  it.each([
    { name: 'laget ble overfullt', afterCount: countResult(3), error: 'team_full' },
    { name: 'etter-tellingen feilet', afterCount: countResult(null, { message: 'boom' }), error: 'db_roster' },
  ])('$name → lag og flight skrives tilbake, cachen er tømt, ?error=$error', async ({ afterCount, error }) => {
    authedAdmin();
    silence('error');

    adminMock = buildSupabaseMock([
      { data: BEST_BALL_GAME, error: null },
      { data: [teamRow('target-user', 3, 3), teamRow('partner', 2, 2)], error: null },
      countResult(1), // before-count
      { data: [{ user_id: 'target-user' }], error: null }, // update
      afterCount,
      { data: [{ user_id: 'target-user' }], error: null }, // revert
    ]);

    const { setPlayerTeam } = await import('./flightActions');
    await expect(setPlayerTeam(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=${error}`);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates.map((c) => c.args[0])).toEqual([
      { team_number: 2, flight_number: 2 },
      { team_number: 3, flight_number: 3 },
    ]);
    expect(lastUpdateFilters(adminMock)).toEqual(
      expect.arrayContaining([
        ['eq', 'team_number', 2],
        ['eq', 'flight_number', 2],
      ]),
    );
  });

  // Same predicate as setPlayerFlight: a withdrawn player is gone too.
  it.each([
    { name: 'spilleren er ikke i spillet', roster: [teamRow('partner', 2, 2)] },
    {
      name: 'spilleren er trukket',
      roster: [{ ...teamRow('target-user', 3, 3), withdrawn_at: '2026-01-10T00:00:00Z' }, teamRow('partner', 2, 2)],
    },
  ])('$name → ?error=player_missing, ingen skriving', async ({ roster }) => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      { data: BEST_BALL_GAME, error: null },
      { data: roster, error: null },
    ]);

    const { setPlayerTeam } = await import('./flightActions');
    await expect(setPlayerTeam(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=player_missing`);
    expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
  });
});

// ─── strokes on a shared ball stay with their team (#3174) ───────────────────

/**
 * The rows both team actions read before they write in a running round where the
 * team shares a ball:
 *   setPlayerTeam:         game, roster, capacity count, scores, then the write
 *   suggestTeamAssignment: game, roster, scores, then the writes
 * No `scores` read when no team gets another owner, or before the start.
 */
describe('a move that would part a team from its strokes', () => {
  const RUNNING_TEXAS = { ...TEXAS_GAME, status: 'active' };
  /** Kari has the lowest id, so team 1's strokes stand on her rows. */
  const ROSTER = [
    teamRow('a-kari', 1, 1),
    teamRow('b-ola', 1, 1),
    teamRow('c-per', 1, 1),
    teamRow('d-jon', 2, 2),
    teamRow('e-nina', 2, 2),
  ];
  const strokes = (user_id: string, holes: (number | null)[], from = 1) =>
    holes.map((n, i) => ({ user_id, hole_number: from + i, strokes: n }));
  const written = () => adminMock.__fromCalls.filter((c) => c.method === 'update').map((c) => c.args[0]);
  const readScores = () => adminMock.__fromCalls.some((c) => c.method === 'from' && c.args[0] === 'scores');

  async function move(userId: string, team: number, queue: Parameters<typeof buildSupabaseMock>[0]) {
    authedAdmin();
    adminMock = buildSupabaseMock(queue);
    const { setPlayerTeam } = await import('./flightActions');
    await expect(setPlayerTeam(GAME_ID, userId, team)).rejects.toBeInstanceOf(RedirectError);
  }
  const MOVED = [{ data: [{ user_id: 'x' }], error: null }, countResult(3)];

  it('Texas in play, Kari holds holes 1-3 → refused, nothing written', async () => {
    await move('a-kari', 2, [
      { data: RUNNING_TEXAS, error: null },
      { data: ROSTER, error: null },
      countResult(2),
      { data: strokes('a-kari', [4, 5, 3]), error: null },
    ]);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=team_has_strokes&team=1`);
    expect(written()).toEqual([]);
  });

  it('the team she comes to has strokes on its old owner → refused, and names that team', async () => {
    await move('a-kari', 2, [
      { data: RUNNING_TEXAS, error: null },
      { data: ROSTER, error: null },
      countResult(2),
      { data: strokes('d-jon', [4]), error: null },
    ]);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=team_has_strokes&team=2`);
    expect(written()).toEqual([]);
  });

  it('the strokes can not be read → refused, nothing written', async () => {
    silence('error');
    await move('a-kari', 2, [
      { data: RUNNING_TEXAS, error: null },
      { data: ROSTER, error: null },
      countResult(2),
      { data: null, error: { message: 'boom' } },
    ]);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?error=db_scores`);
    expect(written()).toEqual([]);
  });

  it('cleared holes are not strokes → moved', async () => {
    await move('a-kari', 2, [
      { data: RUNNING_TEXAS, error: null },
      { data: ROSTER, error: null },
      countResult(2),
      { data: strokes('a-kari', [null, null]), error: null },
      ...MOVED,
    ]);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?status=team_updated`);
    expect(written()).toEqual([{ team_number: 2, flight_number: 2 }]);
  });

  it.each([
    { name: 'a player who owns no rows and gets none', userId: 'e-nina', team: 1, game: RUNNING_TEXAS },
    { name: 'a planned round', userId: 'a-kari', team: 2, game: TEXAS_GAME },
    {
      name: 'a format where each player has their own ball',
      userId: 'a-kari',
      team: 2,
      game: { ...RUNNING_TEXAS, game_mode: 'best_ball', mode_config: { kind: 'best_ball', team_size: 3 } },
    },
  ])('$name → moved as before, no strokes read', async ({ userId, team, game }) => {
    await move(userId, team, [
      { data: game, error: null },
      { data: ROSTER, error: null },
      countResult(2),
      ...MOVED,
    ]);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?status=team_updated`);
    expect(written()).toHaveLength(1);
    expect(readScores()).toBe(false);
  });

  it.each([
    { hole: 6, outcome: 'status=team_updated' },
    { hole: 7, outcome: 'error=team_has_strokes&team=1' },
  ])('Patsome shares the ball from hole 7: strokes on hole $hole → $outcome', async ({ hole, outcome }) => {
    await move('a-kari', 2, [
      { data: { ...RUNNING_TEXAS, game_mode: 'patsome', mode_config: { kind: 'patsome', team_size: 3 } }, error: null },
      { data: ROSTER, error: null },
      countResult(2),
      { data: strokes('a-kari', [4], hole), error: null },
      ...MOVED,
    ]);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?${outcome}`);
  });

  it.each([
    { name: 'takes over the rows of a team with strokes', id: 'a-kari', outcome: 'error=team_has_strokes&team=1', writes: 0 },
    { name: 'takes over no rows', id: 'z-siri', outcome: 'status=team_suggested', writes: 1 },
  ])('«Foreslå lag»: a player who $name → $outcome', async ({ id, outcome, writes }) => {
    authedAdmin();
    adminMock = buildSupabaseMock([
      { data: RUNNING_TEXAS, error: null },
      { data: [teamRow('b-ola', 1, 1), teamRow('c-per', 1, 1), teamRow(id, null, null)], error: null },
      ...(writes === 0 ? [{ data: strokes('b-ola', [4, 5]), error: null }] : [{ data: [{ user_id: id }], error: null }]),
    ]);
    const { suggestTeamAssignment } = await import('./flightActions');
    await expect(suggestTeamAssignment(GAME_ID)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}?${outcome}`);
    expect(written()).toHaveLength(writes);
  });
});

// ─── toggleSignupsClosed ─────────────────────────────────────────────────────

describe('toggleSignupsClosed', () => {
  it('stenger påmeldingen → redirect til ?status=signups_closed', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      {
        data: { id: GAME_ID, status: 'scheduled', registration_mode: 'open' },
        error: null,
      },
      { data: [{ id: GAME_ID }], error: null }, // games.update
    ]);

    const { toggleSignupsClosed } = await import('./flightActions');
    await expect(toggleSignupsClosed(GAME_ID, true)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?status=signups_closed`);
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
    expect(promoteWaitlistMock).not.toHaveBeenCalled();
  });

  it('gjenåpner påmeldingen → redirect til ?status=signups_reopened', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      {
        data: {
          id: GAME_ID,
          status: 'scheduled',
          registration_mode: 'manual_approval',
        },
        error: null,
      },
      { data: [{ id: GAME_ID }], error: null }, // games.update
    ]);

    const { toggleSignupsClosed } = await import('./flightActions');
    await expect(toggleSignupsClosed(GAME_ID, false)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?status=signups_reopened`);
    // #2482: seats freed while closed go to the waiting list on reopening.
    expect(promoteWaitlistMock).toHaveBeenCalledWith(GAME_ID);
  });

  it('en runde i en cup (#3174): ingen skriving, og ingen flyttes opp fra ventelista', async () => {
    authedAdmin();
    adminMock = buildSupabaseMock([
      { data: { id: GAME_ID, status: 'scheduled', registration_mode: 'open', tournament_id: 'cup' }, error: null },
    ]);
    const { toggleSignupsClosed } = await import('./flightActions');
    await expect(toggleSignupsClosed(GAME_ID, false)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups`);
    expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
    expect(promoteWaitlistMock).not.toHaveBeenCalled();
    expect(adminMock.__fromCalls.find((c) => c.method === 'select')!.args[0]).toMatch(/tournament_id, is_round_card, source_game_id/);
  });

  it('0-rad-skriving rapporteres som feil, ikke suksess (#2293)', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      {
        data: { id: GAME_ID, status: 'scheduled', registration_mode: 'open' },
        error: null,
      },
      { data: [], error: null }, // games.update traff 0 rader
    ]);

    const { toggleSignupsClosed } = await import('./flightActions');
    await expect(toggleSignupsClosed(GAME_ID, true)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?error=db_game`);
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('ikke-scheduled spill → redirect til ?error=signups_not_scheduled', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      {
        data: { id: GAME_ID, status: 'active', registration_mode: 'open' },
        error: null,
      },
    ]);

    const { toggleSignupsClosed } = await import('./flightActions');
    await expect(toggleSignupsClosed(GAME_ID, true)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?error=signups_not_scheduled`);
  });

  // Owner's answer 2026-10-12: a club round on «bare inviterte» is open to
  // its members, so the organiser can close it too.
  it('klubbrunde med bare inviterte → stenges, redirect til ?status=signups_closed', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      {
        data: {
          id: GAME_ID,
          status: 'scheduled',
          registration_mode: 'invite_only',
          group_id: 'group-1',
        },
        error: null,
      },
      { data: [{ id: GAME_ID }], error: null }, // games.update
    ]);

    const { toggleSignupsClosed } = await import('./flightActions');
    await expect(toggleSignupsClosed(GAME_ID, true)).rejects.toBeInstanceOf(RedirectError);
    expect(adminMock.from).toHaveBeenCalledTimes(2);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups?status=signups_closed`);
  });

  it('bare inviterte uten klubb → ingen skriving, tilbake til påmeldingssiden', async () => {
    authedAdmin();

    adminMock = buildSupabaseMock([
      {
        data: { id: GAME_ID, status: 'scheduled', registration_mode: 'invite_only', group_id: null },
        error: null,
      },
    ]);

    const { toggleSignupsClosed } = await import('./flightActions');
    await expect(toggleSignupsClosed(GAME_ID, true)).rejects.toBeInstanceOf(RedirectError);
    expect(adminMock.from).toHaveBeenCalledTimes(1);
    expect(lastRedirect()).toBe(`/admin/games/${GAME_ID}/signups`);
  });
});

// ─── spill-lesingen: feil ≠ fravær (#2293) ───────────────────────────────────

/**
 * A failed game read is a DB error, not «the game was not found» (#1441). The
 * mock runs with `strictSingle`, so a rollback from `.maybeSingle()` to
 * `.single()` turns the no-row case into PGRST116 → `db_game`, and goes red.
 */
describe('spill-lesingen i flight- og lag-handlingene', () => {
  // Each action with the page it sends errors to: the signups page for
  // toggleSignupsClosed (#2288), the Startlista for the flight actions
  // (#2289), the game page for the team actions.
  const ACTIONS = {
    suggestFlightAssignment: {
      run: (m: typeof import('./flightActions')) => m.suggestFlightAssignment(GAME_ID),
      path: STARTLISTA,
    },
    setPlayerFlight: {
      run: (m: typeof import('./flightActions')) => m.setPlayerFlight(GAME_ID, 'target-user', 2),
      path: STARTLISTA,
    },
    toggleSignupsClosed: {
      run: (m: typeof import('./flightActions')) => m.toggleSignupsClosed(GAME_ID, true),
      path: `/admin/games/${GAME_ID}/signups`,
    },
    // Reads the game through loadTeamGame (shared with setPlayerTeam).
    suggestTeamAssignment: {
      run: (m: typeof import('./flightActions')) => m.suggestTeamAssignment(GAME_ID),
      path: `/admin/games/${GAME_ID}`,
    },
  };
  const CASES = (Object.keys(ACTIONS) as (keyof typeof ACTIONS)[]).flatMap((action) => [
    { action, read: { data: null, error: { message: 'boom' } }, expected: 'db_game' },
    { action, read: { data: null, error: null }, expected: 'not_found' },
  ]);

  it.each(CASES)('$action: lesing $read.error → ?error=$expected', async ({ action, read, expected }) => {
    authedAdmin();
    adminMock = buildSupabaseMock([read], {}, { strictSingle: true });

    const mod = await import('./flightActions');
    await expect(ACTIONS[action].run(mod)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${ACTIONS[action].path}?error=${expected}`);
  });
});

// #2451: every organiser path that moves a start group reads the round before
// its write and hands that reading to the varsel after a successful one.
describe('starttid per flight — varsel etter flytting (#2451)', () => {
  it('setPlayerFlight: lest før skrivingen, varsel med arrangøren som avsender etter', async () => {
    authedAdmin();
    adminMock = buildSupabaseMock([
      { data: SOLO_STABLEFORD_GAME, error: null },
      { data: soloRoster(), error: null },
      countResult(2),
      { data: [{ user_id: 'target-user' }], error: null },
      countResult(3),
    ]);
    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(RedirectError);
    expect(readTeeTimeSnapshotMock).toHaveBeenCalledWith(GAME_ID);
    expect(notifyTeeTimeChangedMock).toHaveBeenCalledWith({
      gameId: GAME_ID,
      actorUserId: USER_ID,
      before: TEE_TIMES_BEFORE,
    });
  });

  it('setPlayerFlight: en tapt kappløp skriver tilbake og varsler ingen', async () => {
    authedAdmin();
    silence('error');
    adminMock = buildSupabaseMock([
      { data: SOLO_STABLEFORD_GAME, error: null },
      { data: soloRoster(), error: null },
      countResult(2),
      { data: [{ user_id: 'target-user' }], error: null },
      countResult(5),
      { data: [{ user_id: 'target-user' }], error: null },
    ]);
    const { setPlayerFlight } = await import('./flightActions');
    await expect(setPlayerFlight(GAME_ID, 'target-user', 2)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=flight_full`);
    expect(notifyTeeTimeChangedMock).not.toHaveBeenCalled();
  });
});

describe('setTeeInterval (#2451)', () => {
  it('skriver 12 min, varsler og svarer på Startlista', async () => {
    authedAdmin();
    adminMock = buildSupabaseMock([
      { data: { ...SOLO_STABLEFORD_GAME, tournament_id: null, league_round_id: null, source_game_id: null }, error: null },
      { data: [{ id: GAME_ID }], error: null },
    ]);
    const { setTeeInterval } = await import('./flightActions');
    await expect(setTeeInterval(GAME_ID, 12)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?status=tee_interval_updated`);
    const updates = adminMock.__fromCalls.filter((c) => c.method === 'update');
    expect(updates.map((c) => c.args[0])).toEqual([{ tee_interval_minutes: 12 }]);
    expect(notifyTeeTimeChangedMock).toHaveBeenCalledWith({
      gameId: GAME_ID,
      actorUserId: USER_ID,
      before: TEE_TIMES_BEFORE,
    });
    expect(revalidateTagMock).toHaveBeenCalledWith(`game-${GAME_ID}`, { expire: 0 });
  });

  it('avviser 9 min før noe leses eller skrives', async () => {
    authedAdmin();
    const { setTeeInterval } = await import('./flightActions');
    await expect(setTeeInterval(GAME_ID, 9)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=bad_interval`);
    expect(adminMock.__fromCalls).toEqual([]);
  });

  it('en cupkamp får ingen starttider: tilbake uten skriving', async () => {
    authedAdmin();
    adminMock = buildSupabaseMock([
      { data: { ...SOLO_STABLEFORD_GAME, tournament_id: 'cup-1', league_round_id: null, source_game_id: null }, error: null },
    ]);
    const { setTeeInterval } = await import('./flightActions');
    await expect(setTeeInterval(GAME_ID, 10)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(STARTLISTA);
    expect(adminMock.__fromCalls.filter((c) => c.method === 'update')).toEqual([]);
    expect(notifyTeeTimeChangedMock).not.toHaveBeenCalled();
  });

  it('0 rader er en feil, ikke «oppdatert», og ingen varsler', async () => {
    authedAdmin();
    silence('error');
    adminMock = buildSupabaseMock([
      { data: { ...SOLO_STABLEFORD_GAME, tournament_id: null, league_round_id: null, source_game_id: null }, error: null },
      { data: [], error: null },
    ]);
    const { setTeeInterval } = await import('./flightActions');
    await expect(setTeeInterval(GAME_ID, 10)).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=db_game`);
    expect(notifyTeeTimeChangedMock).not.toHaveBeenCalled();
  });

  it('en som verken er admin eller arrangør stoppes før noe skrives', async () => {
    authedNonCreator();
    const { setTeeInterval } = await import('./flightActions');
    await expect(setTeeInterval(GAME_ID, 10)).rejects.toBeInstanceOf(RedirectError);
    expect(adminMock.__fromCalls).toEqual([]);
  });
});

describe('Startlista i en bunt (#3174)', () => {
  const round = (links: object) => ({ data: { id: GAME_ID, status: 'scheduled', game_mode: 'solo_strokeplay', mode_config: { kind: 'solo_strokeplay' }, tournament_id: 'cup-1', is_round_card: false, source_game_id: null, ...links }, error: null });
  const ACTIONS = { suggestFlightAssignment: (m: typeof import('./flightActions')) => m.suggestFlightAssignment(GAME_ID), setPlayerFlight: (m: typeof import('./flightActions')) => m.setPlayerFlight(GAME_ID, 'u1', 2) };

  it.each([
    ['suggestFlightAssignment', 'a round card', { is_round_card: true }, [], 'cup_roster_locked'],
    ['suggestFlightAssignment', 'a round that matches read', {}, [{ data: [{ id: 'm1' }], error: null }], 'cup_roster_locked'],
    ['suggestFlightAssignment', 'a failed read', {}, [{ data: null, error: { message: 'boom' } }], 'db_game'],
    ['setPlayerFlight', 'a round card', { is_round_card: true }, [], 'cup_roster_locked'],
    ['setPlayerFlight', 'a match that reads a round', { source_game_id: 'r1' }, [], 'cup_roster_locked'],
  ] as const)('%s refuses %s, and no row changes', async (action, _what, links, readers, error) => {
    silence('error');
    authedAdmin();
    adminMock = buildSupabaseMock([round(links), ...readers, { data: fivePlayers(), error: null }]);

    await expect(ACTIONS[action](await import('./flightActions'))).rejects.toBeInstanceOf(RedirectError);
    expect(lastRedirect()).toBe(`${STARTLISTA}?error=${error}`);
    expect(adminMock.__fromCalls.some((c) => c.method === 'update')).toBe(false);
  });
});
