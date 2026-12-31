// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { createAdminClientMock, type QueryOp } from '@/lib/supabase/testing/adminClientMock';

/** Type A (#3174): hvilken kamp bekreftelsen advarer om i en splittet cup-dag. */

const game = (id: string, game_mode: string, source_game_id: string | null = null) => ({
  id, status: 'scheduled', game_mode, mode_config: {}, is_round_card: false, source_game_id, tournament_match_label: id, hole_from: 1, hole_to: 18, scheduled_tee_off_at: null, created_at: id,
});
const player = (game_id: string, user_id: string, team_number: number) => ({ game_id, user_id, team_number, withdrawn_at: null, users: null });

let undone: 'left' | 'card' | null = null;
const OUT = '2026-09-09T20:00:00.000Z';
/** Trekket til Nina er angret: dag 1 er avgjort, dag 2 står igjen. */
const afterUndo = {
  left: {
    games: [
      game('best-ball', 'best_ball'),
      { ...game('singel-1', 'singles_matchplay'), status: 'active', mode_config: { left_round_id: 'best-ball' } },
      game('dag-2', 'singles_matchplay'),
    ],
    players: [{ ...player('best-ball', 'nina', 2), withdrawn_at: OUT }, player('dag-2', 'nina', 2), player('dag-2', 'ola', 1)],
  },
  card: {
    games: [
      { ...game('kort', 'solo_strokeplay'), status: 'finished', is_round_card: true },
      game('dag-1', 'singles_matchplay', 'kort'),
      game('dag-2', 'singles_matchplay'),
    ],
    players: [
      { ...player('kort', 'nina', 2), withdrawn_at: OUT },
      { ...player('dag-1', 'nina', 2), withdrawn_at: OUT }, player('dag-1', 'ola', 1),
      player('dag-2', 'nina', 2), player('dag-2', 'ola', 1),
    ],
  },
};

const fake = createAdminClientMock({
  respond: (op: QueryOp) => {
    if (undone && op.table === 'games') return { data: afterUndo[undone].games };
    if (undone && op.table === 'game_players') return { data: afterUndo[undone].players };
    if (op.table === 'tournaments') return { data: { id: 'cup', status: 'active' } };
    if (op.table === 'games') return { data: [game('best-ball', 'best_ball'), game('singel-1', 'singles_matchplay', 'best-ball'), game('singel-2', 'singles_matchplay', 'best-ball')] };
    return {
      data: [
        ...[['kari', 1], ['ola', 1], ['per', 2], ['nina', 2]].map(([id, side]) => player('best-ball', id as string, side as number)),
        player('singel-1', 'kari', 1), player('singel-1', 'per', 2), player('singel-2', 'ola', 1), player('singel-2', 'nina', 2),
      ],
    };
  },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => fake.client }));

import { loadCupWithdrawalContext } from './cupWithdrawalContext';

describe('loadCupWithdrawalContext', () => {
  it('trekket til Nina stopper best ballen singlene leser, og ikke singelen hennes', async () => {
    const context = await loadCupWithdrawalContext({ tournamentId: 'cup', userId: 'nina', unknownLabel: 'Ukjent' });
    expect(context?.pending.map((match) => [match.gameId, match.stopsSharedRound])).toEqual([['best-ball', true], ['singel-2', false]]);
    expect(context?.pending[0].holes).toEqual({ from: 1, to: 18 });
  });

  it.each([
    ['den andre singelen startet uten best ballen', 'left', 'best-ball'],
    ['rundekortet er ferdig', 'card', 'dag-1'],
  ] as const)('etter en angring kan Nina trekkes på nytt: %s', async (_what, state, decided) => {
    undone = state;
    const context = await loadCupWithdrawalContext({ tournamentId: 'cup', userId: 'nina', unknownLabel: 'Ukjent' });
    undone = null;
    expect(context?.pending.map((match) => [match.gameId, match.alreadyWithdrawn])).toEqual([['dag-2', false]]);
    expect(context?.decided.map((match) => match.gameId)).toEqual([decided]);
  });
});
