// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { createAdminClientMock, type QueryOp } from '@/lib/supabase/testing/adminClientMock';

/** Type A (#3174): hvilken kamp bekreftelsen advarer om i en splittet cup-dag. */

const game = (id: string, game_mode: string, source_game_id: string | null = null) => ({
  id, status: 'scheduled', game_mode, mode_config: {}, source_game_id, tournament_match_label: id, scheduled_tee_off_at: null, created_at: id,
});
const player = (game_id: string, user_id: string, team_number: number) => ({ game_id, user_id, team_number, withdrawn_at: null, users: null });

const fake = createAdminClientMock({
  respond: (op: QueryOp) => {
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
  });
});
