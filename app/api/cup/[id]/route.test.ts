// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';
import { buildSupabaseMock, type QueryResult } from '@/tests/serverActionMocks';
import type { CupSnapshot } from '@/lib/cup/getCupSnapshot';
import noMessages from '@/messages/no.json';

/**
 * Type A (#2752): rutas port for cup-rommet. Snapshotet har sin egen suite og
 * formen `buildAppCupView.test.ts`; her står porten: uten token ingenting, en
 * klubb-cup er 404 for en utenforstående (samme regel som nettsiden,
 * `canViewCupPageAs`, ekte her), og svaret mens cupen pågår inneholder ingen
 * poeng. Når cupen er ferdig, er tallene snapshotets.
 */

const CUP = '44444444-4444-4444-8444-444444444444';
const ME = '11111111-1111-4111-8111-111111111111';
const OUTSIDER = '99999999-9999-4999-8999-999999999999';

let lineupRows: unknown[] = [];
let lineupError: { message: string } | null = null;
let guestRows: { id: string }[] = [];
let guestError: { message: string } | null = null;

function respond(op: QueryOp): QueryResponse {
  if (op.table === 'cup_lineup_sessions') return { data: lineupRows, error: lineupError };
  if (op.table === 'tournament_participants') return { data: null, count: 6, error: null } as QueryResponse;
  // Gjestene i gruppene, og om kalleren er global admin (`gameOrganiserAccess`).
  if (op.table === 'users' && op.filters.some((f) => f.column === 'is_guest')) return { data: guestRows, error: guestError };
  if (op.table === 'users') return { data: { is_admin: false }, error: null };
  if (op.table === 'games') {
    const mine = op.filters.some((f) => f.value !== 'kort-3');
    return { data: { created_by: mine ? ME : 'en annen', league_round_id: null }, error: null };
  }
  throw new Error(`ruta leser ikke ${op.table} med admin-klienten`);
}

const fake = createAdminClientMock({ tokens: { 'token-meg': ME, 'token-fremmed': OUTSIDER }, respond });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

let caller: ReturnType<typeof buildSupabaseMock>;
vi.mock('@/lib/api/appAuth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/appAuth')>();
  return { ...actual, callerScopedClient: () => caller };
});

let snapshot: CupSnapshot | null = null;
vi.mock('@/lib/cup/getCupSnapshot', () => ({
  getCupSnapshot: async () => snapshot,
}));

const lineupAccess = vi.hoisted(() => ({ loadCupLineupAccessForUser: vi.fn() }));
vi.mock('@/lib/cup/lineupAccess', () => ({
  loadCupLineupAccessForUser: lineupAccess.loadCupLineupAccessForUser,
}));

import { NextRequest } from 'next/server';
import { GET } from './route';
import { APP_CUP_UNKNOWN_PLAYER } from '@/lib/cup/buildAppCupView';

function cup(status: 'draft' | 'active' | 'finished', groupId: string | null = null): CupSnapshot {
  return {
    tournament: {
      id: CUP,
      name: 'Klubbmesterskapet',
      team_1_name: 'Team Nord',
      team_2_name: 'Team Sør',
      points_to_win: 14.5,
      status,
      winner_team: status === 'finished' ? 1 : null,
      created_by: 'organiser',
      created_at: '2026-11-01T08:00:00Z',
      started_at: '2026-11-01T09:00:00Z',
      finished_at: null,
      group_id: groupId,
      win_points: 1,
      tie_points: 0.5,
    },
    leaderboard: {
      team1Name: 'Team Nord',
      team2Name: 'Team Sør',
      team1Points: 7.5,
      team2Points: 3.5,
      pointsToWin: 14.5,
      winner: status === 'finished' ? 1 : null,
      matches: [
        {
          gameId: 'kamp-1',
          matchLabel: 'Singel 1',
          team1PlayerName: 'Meg',
          team2PlayerName: 'Kari',
          gameMode: 'singles_matchplay',
          status: 'finished',
          result: { winnerSide: 1, formatted: '3&2' },
          team1UserIds: [ME],
          team2UserIds: ['kari'],
          pointsTeam1: 1,
          pointsTeam2: 0,
        },
      ],
      finishedMatches: 1,
      remainingMatches: 0,
      sideAwardPoints: { team1: 0, team2: 0 },
    },
    roster: {
      team1: [{ userId: ME, name: 'Meg', nickname: null }],
      team2: [{ userId: 'kari', name: 'Kari', nickname: null }],
    },
    sideAwards: [],
    performanceInputs: [],
    rounds: [],
  } as unknown as CupSnapshot;
}

function call(token?: string, id = CUP) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  return GET(new NextRequest(`http://localhost/api/cup/${id}`, { headers }), {
    params: Promise.resolve({ id }),
  });
}

function callerAnswers(tables: Record<string, QueryResult>) {
  const byTable = Object.fromEntries(Object.entries(tables).map(([table, row]) => [table, [row]]));
  caller = buildSupabaseMock([], {}, { byTable });
}

beforeEach(() => {
  fake.reset();
  snapshot = cup('active');
  lineupRows = [];
  lineupError = null;
  guestRows = [];
  guestError = null;
  lineupAccess.loadCupLineupAccessForUser.mockResolvedValue({ role: { kind: 'none' }, participants: [] });
  callerAnswers({});
});

describe('dørene i rommet', () => {
  it('«Styr cupen» følger databasens svar, spurt som kalleren', async () => {
    caller = buildSupabaseMock([], { can_manage_tournament: true }, { byTable: {} });
    expect(await (await call('token-meg')).json()).toMatchObject({ canManage: true });
    expect(caller.__rpcCalls).toEqual([{ name: 'can_manage_tournament', params: { p_tournament_id: CUP } }]);

    caller = buildSupabaseMock([], { can_manage_tournament: false }, { byTable: {} });
    expect(await (await call('token-meg')).json()).toMatchObject({ canManage: false });
  });

  it('spillerlista har tallet bare i et utkast, og bare for arrangøren', async () => {
    snapshot = cup('draft');
    caller = buildSupabaseMock([], { can_manage_tournament: true }, { byTable: {} });
    expect((await (await call('token-meg')).json()).participantCount).toBe(6);

    snapshot = cup('active');
    caller = buildSupabaseMock([], { can_manage_tournament: true }, { byTable: {} });
    expect((await (await call('token-meg')).json()).participantCount).toBeNull();

    snapshot = cup('draft');
    caller = buildSupabaseMock([], { can_manage_tournament: false }, { byTable: {} });
    expect((await (await call('token-meg')).json()).participantCount).toBeNull();
  });

  it('en lesefeil på det svaret er 500, ikke «du styrer ikke»', async () => {
    caller = buildSupabaseMock([], {}, { rpcErrors: { can_manage_tournament: { message: 'boom' } } });
    expect((await call('token-meg')).status).toBe(500);
  });
});

describe('hvilke kamper appen kan åpne', () => {
  it('svaret er det kalleren selv får lese, med kallerens klient', async () => {
    callerAnswers({ games: { data: [{ id: 'kamp-1' }], error: null } });
    const open = await (await call('token-meg')).json();
    expect(open.matches[0]).toMatchObject({ gameId: 'kamp-1', mine: true, canOpen: true });

    // RLS skjuler spillet (for eksempel et utkast): ingen knapp, selv for den som spiller.
    callerAnswers({ games: { data: [], error: null } });
    const hidden = await (await call('token-meg')).json();
    expect(hidden.matches[0]).toMatchObject({ gameId: 'kamp-1', mine: true, canOpen: false });
  });

  it('en lesefeil er 500, ikke en cup der ingen kamp kan åpnes', async () => {
    callerAnswers({ games: { data: null, error: { message: 'boom' } } });
    expect((await call('token-meg')).status).toBe(500);
  });
});

// Veien fra en ferdig cup til «Send resultatet til gjesten» i hver gruppe.
describe('gruppene der du kan sende resultatet til en gjest', () => {
  const card = (gameId: string, ids: string[]) => ({
    gameId,
    label: null,
    mode: 'solo',
    players: ids.map((userId) => ({ userId, team: 1, name: userId, nickname: null, withdrawnAt: null })),
    holes: [],
    scores: [],
    matches: [],
  });
  const withGroups = (status: 'active' | 'finished', neverStarted?: string) => {
    const roundCards = ['kort-1', 'kort-2', 'kort-3'].map((gameId) => ({
      gameId,
      status: gameId === neverStarted ? 'scheduled' : status,
    }));
    snapshot = { ...cup(status), roundCards, rounds: [card('kort-1', ['a']), card('kort-2', ['gjest-2']), card('kort-3', ['gjest-3'])] } as unknown as CupSnapshot;
    guestRows = [{ id: 'gjest-2' }, { id: 'gjest-3' }];
  };
  const manages = (yes: boolean) => {
    caller = buildSupabaseMock([], { can_manage_tournament: yes });
  };
  const marked = async () =>
    ((await (await call('token-meg')).json()).live.groups as { guestResult?: true }[]).map((group) => group.guestResult ?? false);

  it('bare gruppene med en gjest, der du er arrangør for runden', async () => {
    withGroups('finished');
    manages(true);
    expect(await marked()).toEqual([false, true, false]);
  });

  // #3174: en runde som ikke ble spilt, har ingen resultater å sende.
  it('ikke en gruppe som aldri startet, selv om cupen er ferdig', async () => {
    withGroups('finished', 'kort-2');
    manages(true);
    expect(await marked()).toEqual([false, false, false]);
  });

  it.each([
    ['cupen pågår', 'active', true],
    ['du styrer ikke cupen', 'finished', false],
  ] as const)('ingen når %s, og gjestene leses ikke', async (_, status, canManage) => {
    withGroups(status);
    manages(canManage);
    expect(await marked()).toEqual([false, false, false]);
    expect(fake.ops.some((op) => op.table === 'users')).toBe(false);
  });

  it('en lesefeil på gjestene tar ikke ned cupen', async () => {
    withGroups('finished');
    manages(true);
    guestError = { message: 'nede' };
    expect(await marked()).toEqual([false, false, false]);
  });
});

describe('porten', () => {
  it('uten token: 401 før snapshotet leses', async () => {
    const res = await call();

    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: 'unauthorized' });
  });

  it('en id som ikke er en uuid, eller en cup som ikke finnes: 404', async () => {
    expect((await call('token-meg', 'ikke-en-uuid')).status).toBe(404);
    snapshot = null;
    expect((await call('token-meg')).status).toBe(404);
  });

  it('en personlig cup er åpen for alle innloggede, som på nettet', async () => {
    expect((await call('token-fremmed')).status).toBe(200);
  });

  it('en klubb-cup er 404 for en utenforstående, med samme svar som en cup som ikke finnes', async () => {
    snapshot = cup('active', 'klubb-1');
    callerAnswers({
      group_members: { data: null, error: null },
      users: { data: { is_admin: false }, error: null },
      tournament_participants: { data: null, error: null },
    });

    const res = await call('token-fremmed');

    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: 'not_found' });
  });

  it('en klubb-cup er åpen for klubbens medlemmer, for global admin og for deltakerne', async () => {
    snapshot = cup('active', 'klubb-1');
    callerAnswers({
      group_members: { data: { user_id: OUTSIDER }, error: null },
      users: { data: { is_admin: false }, error: null },
      tournament_participants: { data: null, error: null },
    });
    expect((await call('token-fremmed')).status).toBe(200);

    callerAnswers({
      group_members: { data: null, error: null },
      users: { data: { is_admin: true }, error: null },
      tournament_participants: { data: null, error: null },
    });
    expect((await call('token-fremmed')).status).toBe(200);

    callerAnswers({
      group_members: { data: null, error: null },
      users: { data: { is_admin: false }, error: null },
      tournament_participants: { data: { user_id: OUTSIDER }, error: null },
    });
    expect((await call('token-fremmed')).status).toBe(200);

    // Står i rosteret: ingen oppslag trengs.
    callerAnswers({});
    expect((await call('token-meg')).status).toBe(200);
  });

  it('en lesefeil er 500 med fast kode, aldri 404 og aldri databasens tekst', async () => {
    snapshot = cup('active', 'klubb-1');
    callerAnswers({
      group_members: { data: null, error: { message: 'connection details' } },
      users: { data: null, error: null },
      tournament_participants: { data: null, error: null },
    });

    const res = await call('token-fremmed');

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: 'load_failed' });
  });
});

describe('hva som går ut', () => {
  it('mens cupen pågår inneholder svaret ingen poeng, vinner eller resultat (#1468)', async () => {
    const res = await call('token-meg');
    const text = await res.text();

    expect(res.status).toBe(200);
    for (const secret of ['team1Points', '7.5', 'pointsTeam1', 'points1', 'winner', '3&2']) {
      expect(text).not.toContain(secret);
    }
    expect(JSON.parse(text)).toMatchObject({ status: 'active', results: null, pointsToWin: 14.5 });
  });

  it('når cupen er ferdig, er tallene de samme som i snapshotet', async () => {
    snapshot = cup('finished');

    const body = await (await call('token-meg')).json();

    expect(body.results).toMatchObject({
      winner: snapshot.leaderboard.winner,
      team1Points: snapshot.leaderboard.team1Points,
      team2Points: snapshot.leaderboard.team2Points,
    });
    expect(body.matches[0].outcome).toMatchObject({ points1: 1, points2: 0, formatted: '3&2' });
    expect(body.matches[0].mine).toBe(true);
  });

  it('sier om kapteinene setter opp lagene når en økt ikke er avdekket', async () => {
    lineupRows = [{ format: 'singles_matchplay', slot_count: 2, revealed_at: null }];
    const body = await (await call('token-meg')).json();
    expect(body.lineupPending).toBe(true);
    expect(body.lineup).toEqual({ door: null, revealed: null });
  });

  it('en avdekket økt gir kortet, og ingen venter lenger', async () => {
    lineupRows = [{ format: 'singles_matchplay', slot_count: 2, revealed_at: '2026-11-02T10:00:00Z' }];
    const body = await (await call('token-meg')).json();
    expect(body.lineupPending).toBe(false);
    expect(body.lineup.revealed).toEqual({ format: 'singles_matchplay', slotCount: 2 });
  });

  it('rommet leser aldri plassene i et uttak, heller ikke for en kaptein', async () => {
    lineupRows = [{ format: 'singles_matchplay', slot_count: 2, revealed_at: null }];
    lineupAccess.loadCupLineupAccessForUser.mockResolvedValue({
      role: { kind: 'captain', teamNumber: 1 },
      participants: [{ userId: ME, teamNumber: 1, isCaptain: true }],
    });
    const body = await (await call('token-meg')).json();
    expect(body.lineup.door).toEqual({ kind: 'captain' });
    expect(fake.ops.some((op) => op.table === 'cup_lineup_slots')).toBe(false);
    const read = fake.ops.find((op) => op.table === 'cup_lineup_sessions');
    expect(read?.columns).toBe('format, slot_count, revealed_at');
  });

  it('en lesing av tilgangen som feilet, er 500 og ikke en dør som mangler', async () => {
    lineupAccess.loadCupLineupAccessForUser.mockResolvedValue({ role: { kind: 'none' }, participants: [], readFailed: true });
    expect((await call('token-meg')).status).toBe(500);
  });

  it('reserveordet for en ukjent spiller er nettets', () => {
    expect(APP_CUP_UNKNOWN_PLAYER).toBe(noMessages.cup.manage.unknownPlayer);
  });
});
