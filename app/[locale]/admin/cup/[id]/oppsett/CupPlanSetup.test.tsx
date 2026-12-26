import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/cup/getCupSnapshot', () => ({
  getCupSnapshot: async () => ({ tournament: { status: 'draft', group_id: null }, leaderboard: { matches: [] } }),
}));
vi.mock('@/lib/supabase/server', () => ({
  getServerClient: async () => ({
    from: (table: string) => ({
      select: () => ({
        order: () => ({ returns: async () => ({ data: [], error: null }) }),
        eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: `${table} is down` } }) }),
      }),
    }),
  }),
}));

import { CupPlanSetup } from './CupPlanSetup';

describe('CupPlanSetup', () => {
  it('the setup cannot be read: an error, not a page that looks like a cup without one', async () => {
    await expect(CupPlanSetup({ tournamentId: 'cup-1', variant: 'admin' })).rejects.toMatchObject({
      message: 'tournament_plans is down',
    });
  });
});
