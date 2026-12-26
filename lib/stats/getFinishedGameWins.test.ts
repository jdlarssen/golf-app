// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAdminClientMock, type QueryOp, type QueryResponse } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type A (#2894): who the Toppliste's «Seire» and «Runder» count. The tally has its own
 * suite (`clubStats.test.ts`); here the point is the read: a guest and a deleted account
 * («Slettet bruker») are left off, and everyone else's numbers stay the same.
 */

let tables: Record<string, unknown[]>;
const fake = createAdminClientMock({
  respond: (op: QueryOp): QueryResponse => {
    if (op.kind !== 'select') throw new Error(`uventet ${op.kind}`);
    return { data: tables[op.table] ?? [] };
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));

import { getFinishedGameWins } from './getFinishedGameWins';

const game = (id: string) => ({ id, course_id: 'c-1', game_mode: 'strokeplay', mode_config: null, hole_from: 1, hole_to: 18, source_game_id: null, league_round_id: null, is_round_card: false });
const place = (rank: number) => ({ kind: 'placement', rank, fieldSize: 3, isTeam: false });
const live = (name: string) => ({ name, nickname: null, is_guest: false, deleted_at: null });
const player = (gameId: string, userId: string, rank: number, users: object) => ({ game_id: gameId, user_id: userId, withdrawn_at: null, result_summary: place(rank), users });

const DELETED = { name: 'Slettet bruker', nickname: null, is_guest: false, deleted_at: '2026-10-01T00:00:00Z' };

beforeEach(() => {
  fake.reset();
  tables = {
    games: [game('g-1'), game('g-2')],
    game_players: [
      player('g-1', 'u-anne', 1, live('Anne Berg')),
      player('g-1', 'u-del', 2, DELETED),
      player('g-1', 'u-per', 3, live('Per Knutsen')),
      player('g-2', 'u-del', 1, DELETED),
      player('g-2', 'u-per', 2, live('Per Knutsen')),
    ],
  };
});

describe('getFinishedGameWins', () => {
  it('leaves a deleted account out of wins, rounds and names; the others are unchanged', async () => {
    const result = await getFinishedGameWins({ seasonYear: 2026 });

    expect(new Map(result.winnerCounts)).toEqual(new Map([['u-anne', 1]]));
    expect(new Map(result.participationCounts)).toEqual(new Map([['u-anne', 1], ['u-per', 2]]));
    expect(result.userNames.map(([id]) => id).sort()).toEqual(['u-anne', 'u-per']);
  });

  it('asks the users join for deleted_at as well as is_guest', async () => {
    await getFinishedGameWins({ seasonYear: 2026 });

    const read = fake.ops.find((op) => op.table === 'game_players');
    expect(read?.columns).toContain('is_guest, deleted_at');
  });

  it.each([
    ['', { is_round_card: true }],
    // Deleting the cup clears the flag; the team-ball holes stay on the card.
    [', also when its cup is deleted', { mode_config: { kind: 'solo_strokeplay', team_ball: [{ from: 1, to: 6, format: 'foursomes_matchplay' }] } }],
  ])('counts a cup group\'s scorecard once and its matches never (#3174)%s', async (_name, card) => {
    const match = (id: string) => ({ ...game(id), game_mode: 'singles_matchplay', source_game_id: 'card' });
    const won = { kind: 'matchplay', outcome: 'win', margin: '3&2' };
    tables = {
      games: [{ ...game('card'), game_mode: 'solo_strokeplay', ...card }, match('m-1'), match('m-2')],
      game_players: ['card', 'm-1', 'm-2'].map((id) => ({
        ...player(id, 'u-anne', 1, live('Anne Berg')),
        result_summary: id === 'card' ? null : won,
      })),
    };
    const result = await getFinishedGameWins({ seasonYear: 2026 });

    expect(result.participationCounts).toEqual([['u-anne', 1]]);
    expect(result.winnerCounts).toEqual([]);
    // Nobody wins the card, so nothing is computed for it either.
    expect(fake.ops.map((op) => op.table)).not.toContain('scores');
    const read = fake.ops.find((op) => op.table === 'game_players');
    expect(JSON.stringify(read)).not.toContain('m-1');
  });

  it.each([
    ['stroke play: the round counts, and its three matches do not', 'solo_strokeplay', 1, 1],
    // A split cup day: the matches on best ball are games of their own, as before.
    ['best ball: the matches count too', 'best_ball', 1, 4],
  ])('a cup round of %s (#3174)', async (_what, mode, rounds, wins) => {
    const ids = ['round', 'm-1', 'm-2', 'm-3'];
    tables = {
      games: ids.map((id) =>
        id === 'round' ? { ...game(id), game_mode: mode } : { ...game(id), game_mode: 'singles_matchplay', source_game_id: 'round' },
      ),
      game_players: ids.map((id) => ({
        ...player(id, 'u-kari', 1, live('Kari Moe')),
        result_summary: id === 'round' ? player(id, 'u-kari', 1, live('Kari Moe')).result_summary : { kind: 'matchplay', outcome: 'win', margin: '3&2' },
      })),
    };
    const result = await getFinishedGameWins({ seasonYear: 2026 });
    expect(result.participationCounts).toEqual([['u-kari', rounds]]);
    expect(result.winnerCounts).toEqual([['u-kari', wins]]);
  });
});
