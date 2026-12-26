import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

const MATCHES = [
  { gameId: 'a', matchLabel: 'Planlagt', status: 'scheduled', withdrawal: null },
  { gameId: 'b', matchLabel: 'I gang', status: 'active', withdrawal: null },
  { gameId: 'c', matchLabel: 'Avgjort av et trekk', status: 'scheduled', withdrawal: { points: 1 } },
];
vi.mock('@/lib/cup/getCupSnapshot', () => ({
  getCupSnapshot: async () => ({
    tournament: { id: 'cup', name: 'Cupen', status: 'active', group_id: null, points_to_win: 2, team_1_name: 'Rød', team_2_name: 'Blå' },
    leaderboard: { matches: MATCHES, finishedMatches: 0 },
    roster: { team1: [], team2: [] },
    sideAwards: [],
  }),
}));
vi.mock('@/lib/cup/loadCupSideReports', () => ({ loadCupSideReports: async () => [] }));
vi.mock('@/lib/cup/matchSubmissionStatus', () => ({ activeCupHosts: () => [], matchBlocksOneTapFinish: () => false }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));
vi.mock('./CupActionsSection', () => ({ CupActionsSection: () => null }));
vi.mock('./SideAwardsPanel', () => ({ SideAwardsPanel: () => null }));
vi.mock('./CupMatchList', () => ({ CupMatchList: () => null }));
vi.mock('./CupDoorsSection', () => ({ CupDoorsSection: () => null }));
vi.mock('./CupLineupDoor', () => ({ CupLineupDoor: () => null }));

import { CupManagement } from './CupManagement';
import { CupActionsSection } from './CupActionsSection';

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children as ReactNode)];
}

/** #3174: a match under way is finished with the cup, and one a withdrawal decided has its points. */
it('only the planned match is said to lose its points', async () => {
  const page = elements(await CupManagement({ tournamentId: 'cup', variant: 'admin' }));
  expect(page.find((el) => el.type === CupActionsSection)?.props.unstartedMatches).toEqual(['Planlagt']);
});
