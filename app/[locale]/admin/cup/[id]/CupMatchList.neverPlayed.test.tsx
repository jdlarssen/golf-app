import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { CupMatchSummary } from '@/lib/cup/computeCupLeaderboard';
import type { SwapPlayerOption } from './SwapMatchPlayer';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

const admin = createAdminClientMock({ respond: () => ({ data: [] }) });
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin.client }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));
vi.mock('@/lib/admin/auth', () => ({ getRoleContext: async () => ({ userId: 'per', isAdmin: true }) }));
vi.mock('@/lib/cup/getCupCandidatePlayers', () => ({ getCupCandidatePlayers: async () => [{ id: 'anne', displayName: 'Anne' }] }));
vi.mock('./SwapMatchPlayer', () => ({
  SwapMatchPlayer: ({ gameId, outOptions }: { gameId: string; outOptions: SwapPlayerOption[] }) => (
    <p data-testid={`swap-${gameId}`}>{outOptions.map((o) => o.userId).join(' ')}</p>
  ),
}));

import { CupMatchList } from './CupMatchList';

const match = (gameId: string, team1UserIds: string[], team2UserIds: string[], over: Partial<CupMatchSummary>): CupMatchSummary =>
  ({ gameId, matchLabel: gameId, gameMode: 'singles_matchplay', status: 'scheduled', result: null, team1PlayerName: '', team2PlayerName: '', team1UserIds, team2UserIds, ...over }) as CupMatchSummary;

/** #3174: Nina is back, but the best ball is decided. She can be swapped in her singles match. */
it('a match that is never played has no swap, and offers nobody in the one that is', async () => {
  const matches = [
    match('best', ['kari', 'ola'], ['per', 'nina'], { neverPlayed: true }),
    match('singel', ['ola'], ['nina'], { sourceGameId: 'best' }),
  ];
  render(
    await CupMatchList({ tournamentId: 'cup', isClub: true, groupId: null, matches, rounds: [], roster: { team1: [], team2: [] }, team1Name: 'A', team2Name: 'B', cupActive: true, leftBehind: new Set() }),
  );
  expect(screen.queryByTestId('swap-best')).toBeNull();
  expect(screen.getByTestId('swap-singel')).toHaveTextContent('ola nina');
});
