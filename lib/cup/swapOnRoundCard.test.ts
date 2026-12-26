// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';
import { groupsFromNumbers } from './cupGroups';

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

function respond(op: QueryOp): QueryResponse {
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
/** Kari's friends. Selma is not one of them. */
vi.mock('./getCupCandidatePlayers', () => ({ getCupCandidatePlayers: async () => [{ id: 'per', displayName: 'Per' }, { id: 'ola', displayName: 'Ola' }] }));

import { swapCupMatchPlayerCore } from './swapCupMatchPlayerCore';

const GROUP_1 = { team1: ['aksel', 'ola'], team2: ['kari', 'siv'] };
const GROUP_2 = { team1: ['per', 'odd'], team2: ['liv', 'mia'] };

/** Two groups with a scorecard and one match each, everyone on the list with team and group. */
function setUp(isRoundCard = true) {
  const groups = [GROUP_1, GROUP_2];
  const everyone = groups.flatMap((g) => [...g.team1, ...g.team2]);
  tables = {
    games: groups.flatMap((_, i) => [
      { id: `card-${i + 1}`, tournament_id: 'cup', status: 'scheduled', source_game_id: null, is_round_card: isRoundCard, tournament_match_label: isRoundCard ? `Gruppe ${i + 1}` : `Greensome ${i + 1}` },
      { id: `match-${i + 1}`, tournament_id: 'cup', status: 'scheduled', source_game_id: `card-${i + 1}`, is_round_card: false, tournament_match_label: 'Best ball 1–6' },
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
    users: [...everyone, 'selma', 'nils'].map((id) => ({ id, name: id, nickname: null, gender: 'mens', level: null, is_guest: false, deleted_at: null, profile_completed_at: '2026-12-01' })),
    user_blocks: [],
  };
}
const signUp = (user_id: string) =>
  tables.tournament_participants.push({ tournament_id: 'cup', user_id, team_number: null, is_captain: false, group_number: null });

const swap = (group: 1 | 2, outUserId: string, inUserId: string) =>
  swapCupMatchPlayerCore(admin.client as never, 'caller' as never, {
    tournamentId: 'cup',
    gameId: `match-${group}`,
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
      .map((p) => ({ id: p.user_id as string, hcpIndex: 10, groupNumber: p.group_number as number | null }));
  const cards = ([1, 2] as const).map((g) => ({ team1: onCard(g, 1), team2: onCard(g, 2), swapped: [] }));
  return groupsFromNumbers(cards as never, team(1) as never, team(2) as never, 'handicap').map((g) => [...g.team1, ...g.team2].sort());
};
const groupsOnCards = () => ([1, 2] as const).map((g) => [...onCard(g, 1), ...onCard(g, 2)].sort());

beforeEach(() => {
  admin.reset();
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

  it('a cup without a round card: the team is not written', async () => {
    setUp(false);
    signUp('selma');
    await swap(1, 'aksel', 'selma');
    expect(seat('selma')).toEqual([null, null]);
  });
});
