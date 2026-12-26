// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';
import { groupsFromNumbers } from './cupGroups';
import { MAX_PERSONAL_CUP_PLAYERS } from './limits';

/**
 * Type A (#3174): a swap in a cup with a built round, against tables that keep
 * what is written. Two swaps after each other read what the first one left, and
 * that is where the group number went wrong. The guard codes, the rollback and
 * the club gate are in `actions.test.ts`.
 */

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;

const matches = (op: QueryOp, row: Row) =>
  op.filters.every(({ op: kind, column, value }) => {
    if (kind === 'eq') return row[column] === value;
    if (kind === 'in') return (value as unknown[]).includes(row[column]);
    if (kind === 'is') return (row[column] ?? null) === value;
    if (kind === 'not') return (row[column] ?? null) !== value;
    return true;
  });

/** What the database answers when the links cannot be written. */
let linksError: { code: string; message: string; details: string } | null = null;

function respond(op: QueryOp): QueryResponse {
  if (op.table === 'scoring_links' && linksError) return { data: null, error: linksError };
  const table = (tables[op.table] ??= []);
  const hit = table.filter((row) => matches(op, row));
  if (op.kind === 'insert') table.push(...([op.payload].flat() as Row[]).map((row) => ({ ...row })));
  if (op.kind === 'upsert') {
    for (const row of op.rows ?? []) {
      if (!table.some((r) => r.user_id === row.user_id)) table.push({ team_number: null, group_number: null, ...row });
    }
  }
  if (op.kind === 'update') hit.forEach((row) => Object.assign(row, op.payload));
  if (op.kind === 'delete') tables[op.table] = table.filter((row) => !hit.includes(row));
  const data = hit.map((row) => ({ ...row, users: tables.users.find((u) => u.id === row.user_id) }));
  return { data: op.single ? (data[0] ?? null) : data };
}

const admin = createAdminClientMock({ respond });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin.client }));
vi.mock('@/lib/notifications/notifyInvitedToGame', () => ({ notifyInvitedToGame: async () => {} }));
/** Kari's friends. Nina is not on the cup's list. Selma is not one of them. */
vi.mock('./getCupCandidatePlayers', () => ({ getCupCandidatePlayers: async () => ['per', 'ola', 'nina'].map((id) => ({ id, displayName: id })) }));

import { swapCupMatchPlayerCore } from './swapCupMatchPlayerCore';

const GROUP_1 = { team1: ['aksel', 'ola'], team2: ['kari', 'siv'] };
const GROUP_2 = { team1: ['per', 'odd'], team2: ['liv', 'mia'] };

/** Two groups with a scorecard and one match each, everyone on the list with team and group. */
function setUp(isRoundCard = true) {
  const groups = [GROUP_1, GROUP_2];
  const everyone = groups.flatMap((g) => [...g.team1, ...g.team2]);
  tables = {
    games: groups.flatMap((_, i) => [
      { id: `card-${i + 1}`, tournament_id: 'cup', status: 'scheduled', source_game_id: null, is_round_card: isRoundCard, tournament_match_label: isRoundCard ? `Gruppe ${i + 1}` : `Greensome ${i + 1}`, tournaments: { status: 'draft' } },
      { id: `match-${i + 1}`, tournament_id: 'cup', status: 'scheduled', source_game_id: `card-${i + 1}`, is_round_card: false, tournament_match_label: 'Best ball 1–6', tournaments: { status: 'draft' } },
    ]),
    game_players: groups.flatMap((g, i) =>
      [`card-${i + 1}`, `match-${i + 1}`].flatMap((game_id) =>
        ([1, 2] as const).flatMap((team) =>
          (team === 1 ? g.team1 : g.team2).map((user_id) => ({ game_id, user_id, team_number: team, flight_number: 1, withdrawn_at: null })),
        ),
      ),
    ),
    tournament_participants: groups.flatMap((g, i) =>
      [...g.team1, ...g.team2].map((user_id) => ({ tournament_id: 'cup', user_id, team_number: g.team1.includes(user_id) ? 1 : 2, is_captain: false, group_number: i + 1 })),
    ),
    users: [...everyone, 'selma', 'nils', 'nina'].map((id) => ({ id, name: id, nickname: null, gender: 'mens', level: null, is_guest: false, deleted_at: null, profile_completed_at: '2026-12-01' })),
    user_blocks: [],
  };
}
const signUp = (user_id: string) =>
  tables.tournament_participants.push({ tournament_id: 'cup', user_id, team_number: null, is_captain: false, group_number: null });

const startCup = () => tables.games.forEach((game) => (game.tournaments = { status: 'active' }));

const swap = (group: 1 | 2, outUserId: string, inUserId: string) => swapIn(`match-${group}`, outUserId, inUserId);
const swapIn = (gameId: string, outUserId: string, inUserId: string) =>
  swapCupMatchPlayerCore(admin.client as never, 'caller' as never, {
    tournamentId: 'cup',
    gameId,
    groupId: null,
    actorUserId: 'kari',
    actorIsAdmin: false,
    outUserId,
    inUserId,
  });

const seat = (user_id: string) => {
  const row = tables.tournament_participants.find((p) => p.user_id === user_id);
  return row && [row.team_number, row.group_number];
};
const onCard = (group: 1 | 2, team: 1 | 2) =>
  tables.game_players.filter((p) => p.game_id === `card-${group}` && p.team_number === team).map((p) => p.user_id as string);
/** The groups the round setup opens with: the cards as they are, and the list’s numbers. */
const groupsInSetup = () => {
  const team = (n: 1 | 2) =>
    tables.tournament_participants
      .filter((p) => p.team_number === n)
      .map((p) => ({ id: p.user_id as string, hcpIndex: p.user_id === 'aksel' ? 1 : 10, groupNumber: p.group_number as number | null }));
  const cards = ([1, 2] as const).map((g) => ({ team1: onCard(g, 1), team2: onCard(g, 2), swapped: [] }));
  return groupsFromNumbers(cards as never, team(1) as never, team(2) as never, 'handicap').map((g) => [...g.team1, ...g.team2].sort());
};
const groupsOnCards = () => ([1, 2] as const).map((g) => [...onCard(g, 1), ...onCard(g, 2)].sort());

beforeEach(() => {
  admin.reset();
  linksError = null;
  setUp();
});

describe('who can be swapped in', () => {
  it('Selma has signed up, but is not Kari’s friend: she goes in for Aksel in the whole group', async () => {
    signUp('selma');
    expect(await swap(1, 'aksel', 'selma')).toEqual({ gameIds: ['card-1', 'match-1'] });
    expect(onCard(1, 1)).toEqual(['ola', 'selma']);
  });

  it('someone who is neither a friend nor on the list is refused', async () => {
    expect(await swap(1, 'aksel', 'nils')).toEqual({ error: 'not_candidate' });
    expect(onCard(1, 1)).toEqual(['aksel', 'ola']);
  });
});

describe('the list has the team and the group of the card after a swap', () => {
  it('a player without a team gets both, and the setup keeps the groups of the cards', async () => {
    signUp('selma');
    await swap(1, 'aksel', 'selma');
    expect(seat('selma')).toEqual([1, 1]);
    expect(seat('aksel')).toEqual([1, null]);
    expect(groupsInSetup()).toEqual(groupsOnCards());
  });

  it('two swaps between two groups: each has the number of their own card', async () => {
    await swap(1, 'ola', 'per');
    await swap(2, 'per', 'ola');
    expect([seat('per'), seat('ola')]).toEqual([[1, 1], [1, 2]]);
    expect(groupsInSetup()).toEqual(groupsOnCards());
  });

  it('a swap that is undone: the one who also plays in the other group gets that number back', async () => {
    // Aksel is ill and out: no number, and the lowest handicap on the team.
    signUp('selma');
    await swap(1, 'aksel', 'selma');
    await swap(1, 'ola', 'per');
    await swap(1, 'per', 'ola');
    expect([seat('per'), seat('ola'), seat('aksel')]).toEqual([[1, 2], [1, 1], [1, null]]);
    expect(groupsInSetup()).toEqual(groupsOnCards());
  });

  it('a singles match beside the round: nobody’s number moves', async () => {
    signUp('selma');
    tables.tournament_participants.find((p) => p.user_id === 'selma')!.team_number = 1;
    tables.games.push({ ...tables.games[1], id: 'single', source_game_id: null, tournament_match_label: 'Singel 1' });
    tables.game_players.push({ game_id: 'single', user_id: 'ola', team_number: 1, withdrawn_at: null }, { game_id: 'single', user_id: 'kari', team_number: 2, withdrawn_at: null });
    expect(await swapIn('single', 'ola', 'selma')).toEqual({ gameIds: ['single'] });
    expect([seat('ola'), seat('selma')]).toEqual([[1, 1], [1, null]]);
  });

  it('a cup without a round card: the team is not written', async () => {
    setUp(false);
    signUp('selma');
    await swap(1, 'aksel', 'selma');
    expect(seat('selma')).toEqual([null, null]);
  });
});

describe('a cup that has started: nobody leaves the list', () => {
  const asGuest = (id: string) => (tables.users.find((user) => user.id === id)!.is_guest = true);

  it.each(['with an account', 'a guest'])('a reserve without a team, not a friend, goes in, out, and in on the other team: %s', async (who) => {
    signUp('selma');
    if (who === 'a guest') asGuest('selma');
    startCup();
    expect(await swap(1, 'aksel', 'selma')).toEqual({ gameIds: ['card-1', 'match-1'] });
    expect(await swap(1, 'selma', 'aksel')).toEqual({ gameIds: ['card-1', 'match-1'] });
    expect(seat('selma')).toEqual([null, null]);
    expect(await swap(1, 'kari', 'selma')).toEqual({ gameIds: ['card-1', 'match-1'] });
    expect(onCard(1, 2)).toEqual(['siv', 'selma']);
  });

  it('a personal cup with a full list: a friend who is not on it goes in', async () => {
    for (let n = tables.tournament_participants.length; n < MAX_PERSONAL_CUP_PLAYERS; n++) {
      signUp(`p${n}`);
      tables.users.push({ ...tables.users[0], id: `p${n}` });
    }
    // Aksel stays on the list in a draft too: he has a team.
    expect(await swap(1, 'aksel', 'nina')).toEqual({ error: 'too_many_players' });
    startCup();
    expect(await swap(1, 'aksel', 'nina')).toEqual({ gameIds: ['card-1', 'match-1'] });
    expect(seat('nina')).toEqual([null, null]);
  });
});

describe('a scoring link is for the four it was made for', () => {
  const link = (game_id: string, over: Row = {}) => ({ id: `link-${game_id}`, game_id, link_key: 'not-a-key', revoked_at: null, ...over });
  const isOff = (game_id: string) => tables.scoring_links.find((row) => row.game_id === game_id)?.revoked_at !== null;
  beforeEach(() => {
    signUp('selma');
    tables.scoring_links = [link('card-1'), link('card-2')];
  });

  it.each(['a draft', 'a cup that has started'])('a swap on the card turns its link off, and no other: %s', async (cup) => {
    if (cup !== 'a draft') startCup();
    expect(await swap(1, 'aksel', 'selma')).toEqual({ gameIds: ['card-1', 'match-1'], linksOff: 1 });
    expect([isOff('card-1'), isOff('card-2')]).toEqual([true, false]);
  });

  it('no link that works: nothing to tell, and one that was off keeps its time', async () => {
    tables.scoring_links = [link('card-1', { revoked_at: 'before' }), link('card-2')];
    expect(await swap(1, 'aksel', 'selma')).toEqual({ gameIds: ['card-1', 'match-1'] });
    expect(tables.scoring_links[0]!.revoked_at).toBe('before');
  });

  it('a swap that is refused leaves the link alone', async () => {
    expect(await swap(1, 'aksel', 'nils')).toEqual({ error: 'not_candidate' });
    expect(isOff('card-1')).toBe(false);
  });

  it('a match beside the round leaves the links alone', async () => {
    tables.games.push({ ...tables.games[1], id: 'single', source_game_id: null, tournament_match_label: 'Singel 1' });
    tables.game_players.push({ game_id: 'single', user_id: 'ola', team_number: 1, withdrawn_at: null }, { game_id: 'single', user_id: 'kari', team_number: 2, withdrawn_at: null });
    expect(await swapIn('single', 'ola', 'selma')).toEqual({ gameIds: ['single'] });
    expect(isOff('card-1')).toBe(false);
  });

  it('the link cannot be turned off: the swap stands, the organiser is told, and only the code is logged', async () => {
    linksError = { code: '57014', message: 'timeout', details: 'not-a-key' };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await swap(1, 'aksel', 'selma')).toEqual({ gameIds: ['card-1', 'match-1'], linksOff: 1 });
    expect(JSON.stringify(log.mock.calls)).toContain('57014');
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/not-a-key|timeout/);
    log.mockRestore();
  });
});
