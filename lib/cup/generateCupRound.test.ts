// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';
import { buildSupabaseMock, type QueryResult } from '@/tests/serverActionMocks';
import { ROUND_TEMPLATES } from './cupTemplates';
import { MAX_PERSONAL_CUP_MATCHES } from './limits';
import { toRoundSetup } from './roundDraft';

/**
 * Type A (#3174): when a built round replaces the one the cup has, and what is
 * left behind when it cannot. The rules for the setup have their own suite.
 */

vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }));

let cards: { id: string; status: string }[];
let otherMatches: { id: string; source_game_id: string | null }[];
let removed: QueryResponse;
let signedUp: QueryResponse;

const filterOf = (op: QueryOp, column: string) => op.filters.find((f) => f.column === column)?.value;

const admin = createAdminClientMock({
  respond: (op) => {
    if (op.table === 'games' && op.kind === 'delete') return removed;
    if (op.table === 'games') return { data: filterOf(op, 'is_round_card') ? cards : otherMatches };
    if (op.table === 'tournament_participants') return signedUp;
    if (op.table === 'users') {
      return { data: (filterOf(op, 'id') as string[]).map((id) => ({ id, gender: 'mens', hcp_index: 10 })) };
    }
    return { data: [] };
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin.client }));

import { generateCupRoundCore } from './generateMatchesCore';

const GROUPS = [
  { team1: ['a', 'b'] as const, team2: ['c', 'd'] as const, swapped: [] },
  { team1: ['e', 'f'] as const, team2: ['g', 'h'] as const, swapped: [] },
];
const SETUP = toRoundSetup(ROUND_TEMPLATES[0].games, GROUPS);
const MATCHES = 12;
const PARTICIPANTS = SETUP.groups.flatMap((g) => g.players.map((p) => ({ user_id: p.userId, team_number: p.team })));

const rowsBack = (n: number): QueryResult => ({ data: Array.from({ length: n }, (_, i) => ({ id: `row-${i}` })), error: null });
const OK: QueryResult = { data: null, error: null };

let caller: ReturnType<typeof buildSupabaseMock>;
function setCaller(games: QueryResult[], players: QueryResult[] = [OK, OK]) {
  caller = buildSupabaseMock([], {}, {
    byTable: {
      tournaments: [{ data: { name: 'Klubbcupen', status: 'draft', group_id: null }, error: null }],
      tournament_plans: [{ data: { course_id: 'course', tee_box_id: 'tee', scheduled_tee_off_at: null }, error: null }],
      tee_boxes: [{ data: { course_id: 'course', archived_at: null }, error: null }],
      games,
      game_players: players,
    },
  });
}
const run = (replaces: string[] = [], over: { setup?: typeof SETUP; isAdmin?: boolean } = {}) =>
  generateCupRoundCore(caller as never, {
    tournamentId: 'cup',
    userId: 'user',
    isAdmin: over.isAdmin ?? false,
    setup: over.setup ?? SETUP,
    replaces,
  });

const written = (table: string) =>
  caller.__fromCalls
    .filter((c) => c.table === table && c.method === 'insert')
    .flatMap((c) => c.args[0] as Record<string, unknown>[]);
const callerDeletes = () => caller.__fromCalls.filter((c) => c.method === 'delete');
const adminDeletes = () => admin.ops.filter((op) => op.kind === 'delete');

beforeEach(() => {
  admin.reset();
  cards = [];
  otherMatches = [];
  removed = { data: [] };
  signedUp = { data: PARTICIPANTS };
  setCaller([rowsBack(2), rowsBack(MATCHES)]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('the first round', () => {
  it('is written as the scorecards, then the matches that read them, in the setup’s order', async () => {
    expect(await run()).toEqual({ ok: true, groupId: null });
    const rows = written('games');
    expect(rows).toHaveLength(2 + MATCHES);
    const cardIds = rows.slice(0, 2).map((r) => r.id);
    expect(rows.slice(0, 2).every((r) => r.is_round_card)).toBe(true);
    expect(rows.slice(2).map((r) => r.source_game_id)).toEqual([
      ...Array(6).fill(cardIds[0]),
      ...Array(6).fill(cardIds[1]),
    ]);
    // The cup lists its matches by `created_at`, and one insert has one `now()`.
    const created = rows.map((r) => r.created_at as string);
    expect(new Set(created).size).toBe(rows.length);
    expect([...created].sort()).toEqual(created);
    expect(written('game_players')).toHaveLength(8 + 2 * (2 * 4 + 4 * 2));
    expect(caller.__fromCalls.filter((c) => c.method === 'insert')).toHaveLength(4);
    expect(adminDeletes()).toEqual([]);
  });
});

describe('two rounds are never made', () => {
  it('a retry after a lost answer meets the round it made, and writes nothing', async () => {
    cards = [{ id: 'new-1', status: 'scheduled' }];
    expect(await run([])).toEqual({ error: 'round_changed' });
    expect(written('games')).toEqual([]);
  });

  it('two at the same time ask for the same ids, and the one that loses deletes nothing', async () => {
    await run();
    const winner = written('games').map((r) => r.id);
    setCaller([{ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "games_pkey"' } }]);
    expect(await run()).toEqual({ error: 'round_changed' });
    // The first insert is the scorecards: the same ids, so the database takes one of them.
    expect(written('games').map((r) => r.id)).toEqual(winner.slice(0, 2));
    expect(callerDeletes()).toEqual([]);
    expect(adminDeletes()).toEqual([]);
  });

  it('two that save different set-ups at the same time also meet on the scorecards', async () => {
    await run();
    const first = written('games').slice(0, 2).map((r) => r.id);
    setCaller([rowsBack(2), rowsBack(4)]);
    await run([], { setup: toRoundSetup(ROUND_TEMPLATES[1].games, GROUPS) });
    expect(written('games').slice(0, 2).map((r) => r.id)).toEqual(first);
  });
});

describe('a changed round', () => {
  beforeEach(() => {
    cards = [{ id: 'old-1', status: 'scheduled' }, { id: 'old-2', status: 'scheduled' }];
  });

  it('is written first, and then the old scorecards go', async () => {
    removed = { data: [{ id: 'old-1' }, { id: 'old-2' }] };
    expect(await run(['old-2', 'old-1'])).toEqual({ ok: true, groupId: null });
    expect(written('games')).toHaveLength(2 + MATCHES);
    expect(adminDeletes()).toHaveLength(1);
    expect(adminDeletes()[0].filters).toEqual(
      expect.arrayContaining([
        { op: 'eq', column: 'tournament_id', value: 'cup' },
        { op: 'eq', column: 'is_round_card', value: true },
        { op: 'eq', column: 'status', value: 'scheduled' },
      ]),
    );
  });

  it('the old round’s matches do not count against the cap; other matches do', async () => {
    const old = Array.from({ length: MAX_PERSONAL_CUP_MATCHES }, (_, i) => ({ id: `m${i}`, source_game_id: 'old-1' }));
    otherMatches = old;
    removed = { data: [{ id: 'old-1' }, { id: 'old-2' }] };
    expect(await run(['old-1', 'old-2'])).toEqual({ ok: true, groupId: null });

    otherMatches = old.map((m) => ({ ...m, source_game_id: null as unknown as string }));
    setCaller([rowsBack(2), rowsBack(MATCHES)]);
    expect(await run(['old-1', 'old-2'])).toEqual({ error: 'too_many_matches' });
  });

  it.each([
    ['another round than the one you saw', ['old-1', 'gone'], 'scheduled', 'round_changed'],
    ['a round you did not see', [], 'scheduled', 'round_changed'],
    ['a group that has started', ['old-1', 'old-2'], 'active', 'round_started'],
  ])('%s: nothing is written', async (_what, replaces, status, error) => {
    cards[1].status = status;
    expect(await run(replaces)).toEqual({ error });
    expect(written('games')).toEqual([]);
    expect(adminDeletes()).toEqual([]);
  });

  it('the matches cannot be written: the new scorecards go, the old round stands', async () => {
    setCaller([rowsBack(2), { data: null, error: { message: 'boom' } }, rowsBack(2)]);
    expect(await run(['old-1', 'old-2'])).toEqual({ error: 'insert_failed' });
    expect(callerDeletes()).toHaveLength(1);
    expect(adminDeletes()).toEqual([]);
  });

  it('the old round will not go: the new one is taken back', async () => {
    setCaller([rowsBack(2), rowsBack(MATCHES), rowsBack(2)]);
    removed = { data: null, error: { message: 'boom' } };
    expect(await run(['old-1', 'old-2'])).toEqual({ error: 'insert_failed' });
    expect(callerDeletes()).toHaveLength(1);
  });
});

describe('a setup the round cannot hold', () => {
  it('a match between two on the same team is refused with the reason', async () => {
    const [group] = SETUP.groups;
    const single = SETUP.matches.find((m) => m.type === 'singles_matchplay')!;
    const setup = {
      ...SETUP,
      groups: [{ ...group, sides: { ...group.sides, [single.id]: { side1: ['a'], side2: ['b'] } } }],
    };
    expect(await run([], { setup })).toEqual({
      error: 'invalid_round_setup',
      message: 'En match går mellom de to cuplagene. Velg spillere fra hvert sitt lag.',
    });
    expect(written('games')).toEqual([]);
  });

  it.each([
    ['has changed team', PARTICIPANTS.map((p) => (p.user_id === 'h' ? { ...p, team_number: 1 } : p)), 'not_members'],
    ['has left the cup', PARTICIPANTS.filter((p) => p.user_id !== 'h'), 'not_members'],
    ['cannot be looked up', null, 'insert_failed'],
  ])('a player who %s since the screen opened: nothing is written', async (_what, data, error) => {
    signedUp = data ? { data } : { data: null, error: { message: 'boom' } };
    expect(await run()).toEqual({ error });
    expect(written('games')).toEqual([]);
  });

  it('no groups', async () => {
    expect(await run([], { setup: { ...SETUP, groups: [] } })).toEqual({ error: 'no_matches' });
  });
});
