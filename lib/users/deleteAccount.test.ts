import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Unit tests for #1012 (grenvalget i sletting) og #1909 (hvem sperren
 * treffer). Supabase-admin-klienten er system-grensen — mocket med ett
 * pre-kanet svar per tabell, pluss spioner for GoTrue-admin-API-et og
 * `anonymize_user`-RPC-en.
 *
 * Svarene er nøklet på TABELL, ikke på rekkefølge: spørringene i blokk-
 * sjekken kjører i `Promise.all`, og en FIFO-kø ville dermed testet
 * kall-rekkefølgen i stedet for regelen. Mocken noterer i tillegg hvilke
 * filtre hver spørring satte, slik at «draft blokkerer ikke» og «ferdig
 * blokkerer ikke» kan bevises for ekte — mocken kan jo ikke filtrere selv.
 *
 * SQL-siden (scrub, frafall, vakter) dekkes av
 * supabase/tests/users_anonymize_withdrawal_test.sql, ikke her.
 */

type QueryResult = { data?: unknown; error?: unknown; count?: number | null };
type SpyFn = (...args: unknown[]) => Promise<{ data: unknown; error: unknown }>;
type Filter = { method: string; args: unknown[] };

const state = {
  /** Svar per tabellnavn. Uoppgitt tabell → tomt svar (ingen treff). */
  tables: {} as Record<string, QueryResult>,
  /** Svaret når blokk-sjekken leser `games` en gang til: rundene matchene leser. */
  sourceRounds: { data: [] } as QueryResult,
  /** The rounds the account made with a payment link (the read filters on `payment_link`). */
  paidRounds: { data: [] } as QueryResult,
  /** Én oppføring per `from(...)`-kjede, i kallsrekkefølge. */
  calls: [] as Array<{ table: string; filters: Filter[] }>,
  rpc: vi.fn<SpyFn>(),
  deleteUser: vi.fn<SpyFn>(),
};

function makeBuilder(table: string) {
  const call = { table, filters: [] as Filter[] };
  const isSourceRead = table === 'games' && state.calls.some((c) => c.table === 'games');
  state.calls.push(call);
  const result = () =>
    Promise.resolve(
      (call.filters.some((f) => f.args[0] === 'payment_link')
        ? state.paidRounds
        : isSourceRead
          ? state.sourceRounds
          : state.tables[table]) ?? { data: null, error: null },
    );
  const proxy: Record<string, unknown> = {};
  for (const m of ['select', 'delete', 'filter', 'eq', 'neq', 'is', 'not', 'in', 'limit']) {
    proxy[m] = (...args: unknown[]) => {
      call.filters.push({ method: m, args });
      return proxy;
    };
  }
  proxy.maybeSingle = () => result();
  proxy.then = (
    onFulfilled: (v: QueryResult) => unknown,
    onRejected?: (e: unknown) => unknown,
  ) => result().then(onFulfilled, onRejected);
  return proxy;
}

vi.mock('server-only', () => ({}));
const expireGameCache = vi.fn();
vi.mock('@/lib/games/expireGameCache', () => ({
  expireGameCache: (...args: unknown[]) => expireGameCache(...args),
}));
vi.mock('@/lib/league/leagueFlight');
const finishFlight = vi.fn<(gameId: string, userId: string) => Promise<string>>();
vi.mock('@/lib/league/finishSimulatorFlight', () => ({
  finishSimulatorFlightIfApproved: (gameId: string, userId: string) => finishFlight(gameId, userId),
}));
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () => ({
    from: (table: string) => makeBuilder(table),
    rpc: (...args: unknown[]) => state.rpc(...args),
    auth: { admin: { deleteUser: (...args: unknown[]) => state.deleteUser(...args) } },
  }),
}));

const { readSimulatorLeagueFlight } = await import('@/lib/league/leagueFlight');
const { deleteOrAnonymizeUser, getDeleteBlockReason } = await import(
  './deleteAccount'
);

const USER_ID = '00000000-0000-4000-a000-000000000001';

/** Tabellene blokk-sjekken faktisk spurte. */
const queriedTables = () => state.calls.map((c) => c.table);
/** Filtrene den (første) spørringen mot `table` satte. */
const filtersFor = (table: string) =>
  state.calls.find((c) => c.table === table)?.filters ?? [];

/** Levende bruker, ingen av delene: utgangspunktet for blokk-testene. */
const livingUser = { data: { is_admin: false, deleted_at: null } };

beforeEach(() => {
  vi.clearAllMocks();
  state.tables = {};
  state.sourceRounds = { data: [] };
  state.paidRounds = { data: [] };
  finishFlight.mockReset().mockResolvedValue('waiting');
  vi.mocked(readSimulatorLeagueFlight).mockReset().mockResolvedValue(null);
  state.calls = [];
  state.rpc.mockResolvedValue({ data: null, error: null });
  state.deleteUser.mockResolvedValue({ data: null, error: null });
});

describe('deleteOrAnonymizeUser', () => {
  it('hard-deletes when the user has no game history', async () => {
    state.tables = {
      users: { data: { deleted_at: null } },
      game_players: { count: 0 },
    };
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: true, mode: 'hard' });
    expect(state.deleteUser).toHaveBeenCalledExactlyOnceWith(USER_ID);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  // #2561: invitations to the address have no FK to the user, so the
  // cascade from the hard delete never reaches them. They go first, matched
  // exactly and case-insensitively, the way anonymize_user matches them.
  it('deletes the invitations to the address before a hard delete', async () => {
    state.tables = {
      users: { data: { deleted_at: null, email: 'Ola.N@example.test' } },
      game_players: { count: 0 },
    };
    let tablesBeforeDelete: string[] = [];
    state.deleteUser.mockImplementation(async () => {
      tablesBeforeDelete = queriedTables();
      return { data: null, error: null };
    });
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: true, mode: 'hard' });
    expect(tablesBeforeDelete).toEqual(
      expect.arrayContaining(['invitations', 'club_invitations']),
    );
    for (const table of ['invitations', 'club_invitations']) {
      expect(filtersFor(table)).toEqual(
        expect.arrayContaining([
          { method: 'delete', args: [] },
          { method: 'filter', args: ['email', 'imatch', '^Ola\\.N@example\\.test$'] },
        ]),
      );
    }
  });

  it.each(['invitations', 'club_invitations'])(
    'stops before the hard delete when %s cannot be deleted',
    async (table) => {
      state.tables = {
        users: { data: { deleted_at: null, email: 'ola@example.test' } },
        game_players: { count: 0 },
        [table]: { data: null, error: { message: 'boom' } },
      };
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
      expect(result).toEqual({ ok: false, reason: 'failed' });
      expect(state.deleteUser).not.toHaveBeenCalled();
      expect(state.rpc).not.toHaveBeenCalled();
    },
  );

  // The callers stop an admin with getDeleteBlockReason, and the database
  // refuses both paths (#1903). This guard keeps a call that slipped past
  // the callers from deleting the admin's invitations before that refusal.
  it('refuses the admin account before deleting anything', async () => {
    state.tables = {
      users: { data: { deleted_at: null, email: 'admin@example.test', is_admin: true } },
      game_players: { count: 0 },
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: false, reason: 'failed' });
    expect(queriedTables()).toEqual(['users']);
    expect(state.deleteUser).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it('falls back to anonymization when hard delete hits a residual FK', async () => {
    state.tables = {
      users: { data: { deleted_at: null } },
      game_players: { count: 0 },
    };
    state.deleteUser
      .mockResolvedValueOnce({ data: null, error: { message: 'FK violation' } }) // hard
      .mockResolvedValueOnce({ data: null, error: null }); // soft
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: true, mode: 'anonymized' });
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith('anonymize_user', {
      p_user_id: USER_ID,
    });
    expect(state.deleteUser).toHaveBeenNthCalledWith(2, USER_ID, true);
  });

  it('anonymizes directly when the user has game history', async () => {
    state.tables = {
      users: { data: { deleted_at: null } },
      game_players: { count: 3 },
    };
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: true, mode: 'anonymized' });
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith('anonymize_user', {
      p_user_id: USER_ID,
    });
    // Kun soft delete — aldri et hard-delete-forsøk som ville feilet på FK.
    expect(state.deleteUser).toHaveBeenCalledExactlyOnceWith(USER_ID, true);
  });

  // #2067: 0174 trekker brukeren ut av aktive spill og fjerner raden fra
  // planlagte. Spillets cachede spillerliste (`game-${id}`) må utløpe med én
  // gang, ellers peker hull-siden på den slettede kapteinen i opptil 15 min,
  // og makkerens nye slag havner på en trukket rad som ikke kan skrives til.
  it('expires the cache of every open game the anonymization changed, after the RPC', async () => {
    state.tables = {
      users: { data: { deleted_at: null } },
      game_players: { count: 2 },
      games: { data: [{ id: 'game-active' }, { id: 'game-scheduled' }] },
    };
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: true, mode: 'anonymized' });
    expect(expireGameCache.mock.calls).toEqual([['game-active'], ['game-scheduled']]);
    expect(expireGameCache.mock.invocationCallOrder[0]).toBeGreaterThan(
      state.rpc.mock.invocationCallOrder[0],
    );
    expect(filtersFor('games')).toEqual(
      expect.arrayContaining([
        { method: 'eq', args: ['game_players.user_id', USER_ID] },
        { method: 'in', args: ['status', ['active', 'draft', 'scheduled']] },
      ]),
    );
  });

  // #3044: the Vipps number or payment link leaves every round the account made,
  // also the finished ones. Their cached copy must not show it for 15 minutes more.
  it('expires the cache of every round the account made with a payment link, once each', async () => {
    state.tables = { users: { data: { deleted_at: null } }, game_players: { count: 2 }, games: { data: [{ id: 'both' }] } };
    state.paidRounds = { data: [{ id: 'both' }, { id: 'finished' }] };
    expect(await deleteOrAnonymizeUser(USER_ID, '[test]')).toEqual({ ok: true, mode: 'anonymized' });
    expect(expireGameCache.mock.calls).toEqual([['both'], ['finished']]);
    const read = state.calls.filter((c) => c.table === 'games')[1];
    expect(read.filters).toEqual(
      expect.arrayContaining([
        { method: 'eq', args: ['created_by', USER_ID] },
        { method: 'not', args: ['payment_link', 'is', null] },
      ]),
    );
    expect(read.filters.some((f) => JSON.stringify(f).includes('status'))).toBe(false);
  });

  it('stops before anonymizing when the read of those rounds fails', async () => {
    state.tables = { users: { data: { deleted_at: null } }, game_players: { count: 2 }, games: { data: [] } };
    state.paidRounds = { data: null, error: { message: 'boom' } };
    expect(await deleteOrAnonymizeUser(USER_ID, '[test]')).toEqual({ ok: false, reason: 'failed' });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it('stops before anonymizing when the open-games read fails', async () => {
    state.tables = {
      users: { data: { deleted_at: null } },
      game_players: { count: 2 },
      games: { data: null, error: { message: 'boom' } },
    };
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: false, reason: 'failed' });
    expect(state.rpc).not.toHaveBeenCalled();
    expect(expireGameCache).not.toHaveBeenCalled();
  });

  // #3044: a player who leaves a simulator-league flight can be the last one it
  // waited for. The flight has no organiser of its own who could finish it.
  it('asks the finish rule about each active league flight, after the RPC and before the login is removed', async () => {
    state.tables = {
      users: { data: { deleted_at: null } },
      game_players: { count: 3 },
      games: {
        data: [
          { id: 'flight', status: 'active', league_round_id: 'r1' },
          { id: 'planned', status: 'scheduled', league_round_id: 'r1' },
          { id: 'ordinary', status: 'active', league_round_id: null },
        ],
      },
    };
    expect(await deleteOrAnonymizeUser(USER_ID, '[test]')).toEqual({ ok: true, mode: 'anonymized' });
    expect(finishFlight.mock.calls).toEqual([['flight', USER_ID]]);
    const [asked] = finishFlight.mock.invocationCallOrder;
    expect(asked).toBeGreaterThan(state.rpc.mock.invocationCallOrder[0]);
    expect(asked).toBeLessThan(state.deleteUser.mock.invocationCallOrder[0]);
  });

  it('finishes no flight when the account could not be anonymized', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    state.tables = {
      users: { data: { deleted_at: null } },
      game_players: { count: 1 },
      games: { data: [{ id: 'flight', status: 'active', league_round_id: 'r1' }] },
    };
    state.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await deleteOrAnonymizeUser(USER_ID, '[test]')).toEqual({ ok: false, reason: 'failed' });
    expect(finishFlight).not.toHaveBeenCalled();
  });

  it('retries only the auth soft delete when deleted_at is already set', async () => {
    state.tables = { users: { data: { deleted_at: '2026-07-03T10:00:00Z' } } };
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: true, mode: 'anonymized' });
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.deleteUser).toHaveBeenCalledExactlyOnceWith(USER_ID, true);
  });

  // #1903: en feilende lesning skal aldri leses som «ikke anonymisert» eller
  // «aldri spilt». `count: null` → `?? 0` ville forsøkt hard delete på en
  // bruker som kan ha historikk — og på admin-kontoen finnes ingen FK som
  // redder den grenen.
  it('reports failure when the users read fails, without touching GoTrue or the RPC', async () => {
    state.tables = {
      users: { data: null, error: { message: 'boom' } },
      game_players: { count: 0 },
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: false, reason: 'failed' });
    expect(state.deleteUser).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it('reports failure when the game_players count fails, without touching GoTrue or the RPC', async () => {
    state.tables = {
      users: { data: { deleted_at: null } },
      game_players: { count: null, error: { message: 'boom' } },
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: false, reason: 'failed' });
    expect(state.deleteUser).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it('reports failure when the game_players count is missing without an error', async () => {
    state.tables = {
      users: { data: { deleted_at: null } },
      game_players: { count: null },
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: false, reason: 'failed' });
    expect(state.deleteUser).not.toHaveBeenCalled();
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it('reports failure when the anonymize RPC errors', async () => {
    state.tables = {
      users: { data: { deleted_at: null } },
      game_players: { count: 1 },
    };
    state.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const result = await deleteOrAnonymizeUser(USER_ID, '[test]');
    expect(result).toEqual({ ok: false, reason: 'failed' });
    expect(state.deleteUser).not.toHaveBeenCalled();
  });
});

describe('getDeleteBlockReason', () => {
  describe('short-circuits before any engagement lookup', () => {
    it('blocks admin accounts', async () => {
      state.tables = { users: { data: { is_admin: true, deleted_at: null } } };
      expect(await getDeleteBlockReason(USER_ID)).toBe('admin_account');
      expect(queriedTables()).toEqual(['users']);
    });

    it('passes an already anonymized account (only the auth retry is left)', async () => {
      state.tables = {
        users: { data: { is_admin: false, deleted_at: '2026-07-03T10:00:00Z' } },
      };
      expect(await getDeleteBlockReason(USER_ID)).toBeNull();
      expect(queriedTables()).toEqual(['users']);
    });

    it('passes a user that does not exist', async () => {
      state.tables = { users: { data: null } };
      expect(await getDeleteBlockReason(USER_ID)).toBeNull();
      expect(queriedTables()).toEqual(['users']);
    });

    // #1903: feilet lesningen, vet vi ikke om kontoen er admin. «Finnes ikke»
    // (0 rader, ingen error) er fortsatt null — det er kun feilen som stopper.
    it('returns check_failed when the users lookup fails, and asks nothing else', async () => {
      state.tables = { users: { data: null, error: { message: 'boom' } } };
      vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(await getDeleteBlockReason(USER_ID)).toBe('check_failed');
      expect(queriedTables()).toEqual(['users']);
      expect(state.rpc).not.toHaveBeenCalled();
    });
  });

  describe('participation no longer blocks (#1909)', () => {
    // `game_players` er ladet med en rad nettopp for å bevise at den aldri
    // konsulteres — frafallet skjer i anonymize_user, ikke via en sperre.
    it.each(['active', 'scheduled'])(
      'passes a player in a %s game they did not organise',
      async (status) => {
        state.tables = {
          users: livingUser,
          game_players: { data: [{ game_id: 'g1', games: { status } }] },
          games: { data: [] },
          tournaments: { data: [] },
          leagues: { data: [] },
        };
        expect(await getDeleteBlockReason(USER_ID)).toBeNull();
        expect(queriedTables()).not.toContain('game_players');
      },
    );

    // Fail-closed (#1909): etter at deltaker-grenen forsvant er disse tre
    // spørringene det eneste som skiller en arrangør fra en anonymisering som
    // etterlater turneringen uten styring. En feilende spørring gir
    // `data: null`, som uten vakten ville lest som «arrangerer ingenting».
    it.each(['games', 'tournaments', 'leagues'])(
      'stops (check_failed) when the %s query fails, instead of reading the error as "nothing"',
      async (failing) => {
        state.tables = {
          users: livingUser,
          games: { data: [] },
          tournaments: { data: [] },
          leagues: { data: [] },
          [failing]: { data: null, error: { message: 'boom' } },
        };
        vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(await getDeleteBlockReason(USER_ID)).toBe('check_failed');
      },
    );

    it('asks only about things the account organises', async () => {
      state.tables = { users: livingUser };
      await getDeleteBlockReason(USER_ID);
      expect(queriedTables()).toEqual([
        'users',
        'games',
        'tournaments',
        'leagues',
      ]);
      for (const table of ['games', 'tournaments', 'leagues']) {
        expect(filtersFor(table)).toContainEqual({
          method: 'eq',
          args: ['created_by', USER_ID],
        });
      }
    });
  });

  describe('organising something unfinished blocks', () => {
    it.each(['active', 'scheduled'])(
      'blocks the creator of a %s game',
      async (status) => {
        state.tables = {
          users: livingUser,
          games: { data: [{ id: `g-${status}`, status, tournament: null }] },
          tournaments: { data: [] },
          leagues: { data: [] },
        };
        expect(await getDeleteBlockReason(USER_ID)).toBe('active_engagements');
      },
    );

    // #3041: a planned match in a finished cup can never start
    // (`finishedCupBlocksPlay`), so it must not hold the account forever.
    describe('a match in a cup', () => {
      const match = (id: string, status: string, cup: string | null) => ({
        id,
        status,
        tournament: cup === null ? null : { status: cup },
      });
      const outcomeFor = (games: unknown[]) => {
        state.tables = {
          users: livingUser,
          games: { data: games },
          tournaments: { data: [] },
          leagues: { data: [] },
        };
        return getDeleteBlockReason(USER_ID);
      };

      it('passes when the only open match is planned in a finished cup', async () => {
        expect(await outcomeFor([match('m1', 'scheduled', 'finished')])).toBeNull();
      });

      it('still blocks when an ordinary planned round comes after that match', async () => {
        expect(
          await outcomeFor([match('m1', 'scheduled', 'finished'), match('g1', 'scheduled', null)]),
        ).toBe('active_engagements');
        // A limit would let the finished cup's match hide the other round.
        expect(filtersFor('games').map((f) => f.method)).not.toContain('limit');
      });

      it('blocks for a planned match in a cup that is still on', async () => {
        expect(await outcomeFor([match('m1', 'scheduled', 'active')])).toBe('active_engagements');
      });

      it('blocks for an active match, also in a finished cup', async () => {
        expect(await outcomeFor([match('m1', 'active', 'finished')])).toBe('active_engagements');
      });

      // The cup is deleted and the round the match reads is over. The match was
      // never started, and only an administrator can remove it.
      const orphan = (status: string) => ({ ...match('m1', status, null), source_game_id: 'round' });

      it.each([
        ['finished', null],
        ['active', 'active_engagements'],
        ['scheduled', 'active_engagements'],
      ])('a planned match without a cup, on a round that is %s: %s', async (status, outcome) => {
        state.sourceRounds = { data: [{ id: 'round', status }] };
        expect(await outcomeFor([orphan('scheduled')])).toBe(outcome);
        expect(state.calls.filter((c) => c.table === 'games')[1]!.filters).toContainEqual({
          method: 'in',
          args: ['id', ['round']],
        });
      });

      it('an active match counts, also when the round it reads is finished', async () => {
        state.sourceRounds = { data: [{ id: 'round', status: 'finished' }] };
        expect(await outcomeFor([orphan('active')])).toBe('active_engagements');
      });

      it('still blocks for an ordinary planned round beside that match', async () => {
        state.sourceRounds = { data: [{ id: 'round', status: 'finished' }] };
        expect(await outcomeFor([orphan('scheduled'), match('g1', 'scheduled', null)])).toBe('active_engagements');
      });

      it('returns check_failed when the round cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        state.sourceRounds = { data: null, error: { message: 'boom' } };
        expect(await outcomeFor([orphan('scheduled')])).toBe('check_failed');
      });
    });

    // #3044: whoever starts a flight in a simulator league is not its organiser
    // (`readSimulatorLeagueFlight`), so the flight must not hold the account.
    describe('a flight in a league', () => {
      const flight = (id: string, status = 'active') => ({ id, status, league_round_id: 'r1', tournament: null });
      const simulatorFlights = (...ids: string[]) =>
        vi.mocked(readSimulatorLeagueFlight).mockImplementation(async (gameId) =>
          ids.includes(gameId)
            ? { gameId, roundId: 'r1', roundLabel: 'Runde 1', leagueId: 'l1', leagueName: 'Vinterliga', isSimulator: true, leagueCreatorId: 'org' }
            : null,
        );
      const outcomeFor = (games: unknown[], leagues: unknown[] = []) => {
        state.tables = {
          users: livingUser,
          games: { data: games },
          tournaments: { data: [] },
          leagues: { data: leagues },
        };
        return getDeleteBlockReason(USER_ID);
      };

      it('passes for the player who started an active flight in a simulator league', async () => {
        simulatorFlights('sim');
        expect(await outcomeFor([flight('sim')])).toBeNull();
      });

      it('blocks for an active flight in an ordinary league', async () => {
        simulatorFlights('sim');
        expect(await outcomeFor([flight('ordinary')])).toBe('active_engagements');
      });

      it('still blocks when an ordinary round stands beside the simulator flight', async () => {
        simulatorFlights('sim');
        expect(
          await outcomeFor([flight('sim'), { id: 'g1', status: 'active', league_round_id: null, tournament: null }]),
        ).toBe('active_engagements');
      });

      it('still blocks the organiser of the simulator league', async () => {
        simulatorFlights('sim');
        expect(await outcomeFor([flight('sim')], [{ id: 'l1' }])).toBe('active_engagements');
      });

      it('returns check_failed when the league cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.mocked(readSimulatorLeagueFlight).mockRejectedValue(new Error('boom'));
        expect(await outcomeFor([flight('sim')])).toBe('check_failed');
      });
    });

    it('blocks the creator of an unfinished cup', async () => {
      state.tables = {
        users: livingUser,
        games: { data: [] },
        tournaments: { data: [{ id: 't1' }] },
        leagues: { data: [] },
      };
      expect(await getDeleteBlockReason(USER_ID)).toBe('active_engagements');
    });

    it('blocks the creator of an unfinished league', async () => {
      state.tables = {
        users: livingUser,
        games: { data: [] },
        tournaments: { data: [] },
        leagues: { data: [{ id: 'l1' }] },
      };
      expect(await getDeleteBlockReason(USER_ID)).toBe('active_engagements');
    });
  });

  // #1910: eneste eier av en klubb med andre medlemmer. Regelen bor i SQL
  // (`is_sole_club_owner`), så her bevises kun at svaret leses riktig.
  describe('sole club owner blocks', () => {
    const nothingOrganised = {
      users: livingUser,
      games: { data: [] },
      tournaments: { data: [] },
      leagues: { data: [] },
    };

    it('asks the SQL rule about the account', async () => {
      state.tables = nothingOrganised;
      await getDeleteBlockReason(USER_ID);
      expect(state.rpc).toHaveBeenCalledExactlyOnceWith('is_sole_club_owner', {
        p_user_id: USER_ID,
      });
    });

    it('blocks the sole owner of a club with other members', async () => {
      state.tables = nothingOrganised;
      state.rpc.mockResolvedValue({ data: true, error: null });
      expect(await getDeleteBlockReason(USER_ID)).toBe('sole_club_owner');
    });

    it('passes when the rule says no', async () => {
      state.tables = nothingOrganised;
      state.rpc.mockResolvedValue({ data: false, error: null });
      expect(await getDeleteBlockReason(USER_ID)).toBeNull();
    });

    it('stops (check_failed) when the club lookup fails', async () => {
      state.tables = nothingOrganised;
      state.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(await getDeleteBlockReason(USER_ID)).toBe('check_failed');
    });

    it('lets the organiser block win when both apply', async () => {
      state.tables = { ...nothingOrganised, games: { data: [{ id: 'g1' }] } };
      state.rpc.mockResolvedValue({ data: true, error: null });
      expect(await getDeleteBlockReason(USER_ID)).toBe('active_engagements');
    });
  });

  describe('nothing left to run passes', () => {
    it('passes the creator of a draft game', async () => {
      // Mocken filtrerer ikke, så draft-caset må bevises på filteret:
      // spørringen ber kun om active/scheduled, altså kan draft aldri treffe.
      state.tables = {
        users: livingUser,
        games: { data: [] },
        tournaments: { data: [] },
        leagues: { data: [] },
      };
      expect(await getDeleteBlockReason(USER_ID)).toBeNull();
      expect(filtersFor('games')).toContainEqual({
        method: 'in',
        args: ['status', ['active', 'scheduled']],
      });
    });

    it('passes the creator of finished games, cups and leagues only', async () => {
      state.tables = {
        users: livingUser,
        games: { data: [] },
        tournaments: { data: [] },
        leagues: { data: [] },
      };
      expect(await getDeleteBlockReason(USER_ID)).toBeNull();
      for (const table of ['tournaments', 'leagues']) {
        expect(filtersFor(table)).toContainEqual({
          method: 'neq',
          args: ['status', 'finished'],
        });
      }
    });
  });
});
