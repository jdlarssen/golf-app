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
let linksSaved: QueryResponse;
let signedUp: QueryResponse;
let members: string[];
let saved: { p_tournament_id: string; p_user_ids: string[]; p_group_numbers: number[] }[];
let placed: (sent: number) => QueryResponse;

const filterOf = (op: QueryOp, column: string) => op.filters.find((f) => f.column === column)?.value;

const admin = createAdminClientMock({
  respond: (op) => {
    if (op.table === 'games' && op.kind === 'delete') return removed;
    if (op.table === 'scoring_links') return linksSaved;
    if (op.table === 'games') return { data: filterOf(op, 'is_round_card') ? cards : otherMatches };
    if (op.table === 'tournament_participants') return signedUp;
    if (op.table === 'group_members') return { data: members.map((user_id) => ({ user_id })) };
    if (op.table === 'users') {
      return { data: (filterOf(op, 'id') as string[]).map((id) => ({ id, gender: 'mens', hcp_index: 10 })) };
    }
    return { data: [] };
  },
});
// #3174: the numbers under «Spillere» are saved in one call, before the games.
const client = Object.assign(admin.client, {
  rpc: async (_name: string, args: (typeof saved)[number]) => {
    saved.push(args);
    return { data: null, error: null, ...placed(args.p_user_ids.length) };
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => client }));

import { generateCupRoundCore } from './generateMatchesCore';

const GROUPS = [
  { team1: ['a', 'b'] as const, team2: ['c', 'd'] as const, swapped: [] },
  { team1: ['e', 'f'] as const, team2: ['g', 'h'] as const, swapped: [] },
];
const SETUP = toRoundSetup(ROUND_TEMPLATES[0].games, GROUPS);
const MATCHES = 12;
const PARTICIPANTS = SETUP.groups.flatMap((g) => g.players.map((p) => ({ user_id: p.userId, team_number: p.team, users: { is_guest: p.userId === 'h', deleted_at: null } })));

type OldLink = { link_key: string; created_at: string; revoked_at: string | null };
/** A scorecard of the old round, as the delete gives it back. */
const oldCard = (group: 1 | 2, userIds: string[], links: OldLink[] = []) => ({
  id: `old-${group}`,
  game_players: userIds.map((user_id) => ({ user_id })),
  scoring_links: links,
});
const OLD_ROUND = [oldCard(1, ['a', 'b', 'c', 'd']), oldCard(2, ['e', 'f', 'g', 'h'])];

const rowsBack = (n: number): QueryResult => ({ data: Array.from({ length: n }, (_, i) => ({ id: `row-${i}` })), error: null });
const OK: QueryResult = { data: null, error: null };

let caller: ReturnType<typeof buildSupabaseMock>;
function setCaller(games: QueryResult[], players: QueryResult[] = [OK, OK], club: string | null = null) {
  caller = buildSupabaseMock([], {}, {
    byTable: {
      tournaments: [{ data: { name: 'Klubbcupen', status: 'draft', group_id: club }, error: null }],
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
  linksSaved = { data: null };
  signedUp = { data: PARTICIPANTS };
  members = [];
  saved = [];
  placed = (sent) => ({ data: sent });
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

describe('the groups under «Spillere»', () => {
  it('are the ones the round was built with', async () => {
    await run();
    expect(saved).toEqual([
      { p_tournament_id: 'cup', p_user_ids: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], p_group_numbers: [1, 1, 1, 1, 2, 2, 2, 2] },
    ]);
  });

  it.each([
    ['cannot be saved', { data: null, error: { message: 'boom' } }],
    ['miss a player who has just left', { data: 7 }],
  ])('%s: no round is made', async (_what, answer) => {
    placed = () => answer;
    expect(await run()).toEqual({ error: 'insert_failed' });
    expect(written('games')).toEqual([]);
  });
});

describe('a club cup', () => {
  const inClub = async (ids: string[]) => {
    members = ids;
    setCaller([rowsBack(2), rowsBack(MATCHES)], undefined, 'club');
    return run();
  };

  it('takes a guest on its list, who is in no club', async () => {
    expect(await inClub(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toEqual({ ok: true, groupId: 'club' });
  });

  it('refuses anyone else who is not a member', async () => {
    expect(await inClub(['a', 'b', 'c', 'd', 'e', 'f'])).toEqual({ error: 'not_members' });
    expect(written('games')).toEqual([]);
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
    removed = { data: OLD_ROUND };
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
    removed = { data: OLD_ROUND };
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

describe('the scoring links the organiser has shared', () => {
  // Not a real key: too short, and the database would refuse it.
  const link = (over: Partial<OldLink> = {}): OldLink => ({ link_key: 'not-a-key', created_at: '2026-12-24T10:00:00Z', revoked_at: null, ...over });
  const linkInserts = () =>
    admin.ops.filter((op) => op.table === 'scoring_links').flatMap((op) => op.payload as unknown as Record<string, unknown>[]);
  const newCardIds = () => written('games').slice(0, 2).map((r) => r.id);
  const save = (cardsOut: ReturnType<typeof oldCard>[]) => {
    cards = [{ id: 'old-1', status: 'scheduled' }, { id: 'old-2', status: 'scheduled' }];
    removed = { data: cardsOut };
    return run(['old-1', 'old-2']);
  };

  it('the same four players: the link goes on to their new card', async () => {
    const result = await save([oldCard(1, ['a', 'b', 'c', 'd']), oldCard(2, ['h', 'e', 'g', 'f'], [link()])]);
    expect(result).toEqual({ ok: true, groupId: null });
    expect(linkInserts()).toEqual([
      { game_id: newCardIds()[1], link_key: 'not-a-key', created_at: '2026-12-24T10:00:00Z', revoked_at: null },
    ]);
    // Not until the old card is gone: the key is unique, and a failed delete takes the new round back.
    expect(admin.ops.findIndex((op) => op.kind === 'delete')).toBeLessThan(admin.ops.findIndex((op) => op.table === 'scoring_links'));
  });

  it('one other player: the link is off on the new card, and the organiser is told', async () => {
    const result = await save([oldCard(1, ['a', 'b', 'c', 'x'], [link()]), oldCard(2, ['e', 'f', 'g', 'h'])]);
    expect(result).toEqual({ ok: true, groupId: null, linksOff: 1 });
    const [row] = linkInserts();
    expect(row).toMatchObject({ game_id: newCardIds()[0], link_key: 'not-a-key' });
    expect(Date.parse(row.revoked_at as string)).not.toBeNaN();
  });

  it('a new save after a swap: the four are the same now, and the link the swap turned off stays off', async () => {
    const off = link({ revoked_at: '2026-12-24T12:00:00Z' });
    expect(await save([oldCard(1, ['a', 'b', 'c', 'd'], [off]), oldCard(2, ['e', 'f', 'g', 'h'])])).toEqual({ ok: true, groupId: null });
    expect(linkInserts().filter((row) => row.revoked_at === null)).toEqual([]);
  });

  it('a link that was off stays off, and the card still knows that one was shared', async () => {
    const [older, newest] = [link({ revoked_at: '2026-12-24T11:00:00Z' }), link({ link_key: 'nor-this', revoked_at: '2026-12-24T12:00:00Z' })];
    expect(await save([oldCard(1, ['a', 'b', 'c', 'd'], [older, newest]), oldCard(2, ['e', 'f', 'g', 'h'])])).toEqual({ ok: true, groupId: null });
    expect(linkInserts()).toEqual([{ ...newest, game_id: newCardIds()[0] }]);
  });

  /** The round keeps one of its two groups, which is then group 1. */
  const saveOneGroup = (group: 1 | 2, cardsOut: ReturnType<typeof oldCard>[]) => {
    cards = [{ id: 'old-1', status: 'scheduled' }, { id: 'old-2', status: 'scheduled' }];
    removed = { data: cardsOut };
    setCaller([rowsBack(1), rowsBack(MATCHES / 2)]);
    placed = () => ({ data: 4 });
    return run(['old-1', 'old-2'], { setup: { ...SETUP, groups: SETUP.groups.slice(group - 1, group) } });
  };

  it('group 1 is gone and group 2 is the same: its link works on, and the one that is gone is not counted', async () => {
    const result = await saveOneGroup(2, [oldCard(1, ['a', 'b', 'c', 'd'], [link({ link_key: 'gone' })]), oldCard(2, ['e', 'f', 'g', 'h'], [link()])]);
    expect(result).toEqual({ ok: true, groupId: null });
    expect(linkInserts()).toEqual([{ ...link(), game_id: newCardIds()[0] }]);
  });

  it('group 2 is gone and two of its players are in group 1: the link is off there, and the organiser is told', async () => {
    const result = await saveOneGroup(1, [oldCard(1, ['a', 'b', 'x', 'y']), oldCard(2, ['c', 'd', 'g', 'h'], [link()])]);
    expect(result).toEqual({ ok: true, groupId: null, linksOff: 1 });
    expect(linkInserts()).toEqual([{ ...link(), game_id: newCardIds()[0], revoked_at: expect.any(String) }]);
  });

  it('the old round will not go: its links are left alone', async () => {
    setCaller([rowsBack(2), rowsBack(MATCHES), rowsBack(2)]);
    cards = [{ id: 'old-1', status: 'scheduled' }, { id: 'old-2', status: 'scheduled' }];
    removed = { data: null, error: { message: 'boom' } };
    expect(await run(['old-1', 'old-2'])).toEqual({ error: 'insert_failed' });
    expect(linkInserts()).toEqual([]);
  });

  it('the links cannot be written: the round stands, the organiser is told, and the key is in no log', async () => {
    linksSaved = { data: null, error: { code: '23505', message: 'duplicate', details: 'Key (link_key)=(not-a-key) already exists.' } as never };
    const off = link({ link_key: 'nor-this', revoked_at: '2026-12-24T11:00:00Z' });
    expect(await save([oldCard(1, ['a', 'b', 'c', 'd'], [link()]), oldCard(2, ['e', 'f', 'g', 'h'], [off])])).toEqual({ ok: true, groupId: null, linksOff: 1 });
    expect(callerDeletes()).toEqual([]);
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain('23505');
    expect(logged).not.toContain('not-a-key');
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
