import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

const MATCHES = [
  { gameId: 'a', sourceGameId: 'card', matchLabel: 'Planlagt', sides: ['Kari', 'Per'], status: 'scheduled', withdrawal: null },
  { gameId: 'b', matchLabel: 'I gang', status: 'active', withdrawal: null, undecidedHoles: [16, 17, 18, 15] },
  { gameId: 'd', matchLabel: 'Levert', sides: ['Selma', 'Nina/Ola'], status: 'active', withdrawal: null, undecidedHoles: [18], allScorecardsSubmitted: true },
  { gameId: 'c', matchLabel: 'Avgjort av et trekk', status: 'scheduled', withdrawal: { points: 1 } },
];
vi.mock('@/lib/cup/getCupSnapshot', () => ({
  getCupSnapshot: async () => ({
    tournament: { id: 'cup', name: 'Cupen', status: 'active', group_id: null, points_to_win: 2, team_1_name: 'Rød', team_2_name: 'Blå' },
    leaderboard: { matches: MATCHES, finishedMatches: 0 },
    roundCards: [{ gameId: 'card', status: 'active' }],
    roster: { team1: [], team2: [] },
    sideAwards: [],
  }),
}));
vi.mock('@/lib/cup/loadCupSideReports', () => ({ loadCupSideReports: async () => null }));
vi.mock('@/lib/cup/matchSubmissionStatus', () => ({ activeCupHosts: () => [], matchBlocksOneTapFinish: (m: { allScorecardsSubmitted?: boolean }) => !m.allScorecardsSubmitted }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));
vi.mock('./CupActionsSection', () => ({ CupActionsSection: () => null }));
vi.mock('./SideAwardsPanel', () => ({ SideAwardsPanel: () => null }));
vi.mock('./CupMatchList', () => ({ CupMatchList: () => null }));
vi.mock('./CupDoorsSection', () => ({ CupDoorsSection: () => null }));
vi.mock('./CupLineupDoor', () => ({ CupLineupDoor: () => null }));

const { startRestOfRound, after } = vi.hoisted(() => ({
  startRestOfRound: vi.fn(),
  after: vi.fn<(task: () => unknown) => void>(),
}));
vi.mock('@/lib/games/syncDerivedGamesStatus', () => ({ startRestOfRound }));
vi.mock('next/server', async (original) => ({ ...(await original<object>()), after }));

import { CupManagement } from './CupManagement';
import { CupActionsSection } from './CupActionsSection';
import { CupMatchList } from './CupMatchList';

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children as ReactNode)];
}

/** #3174: a match under way is finished with the cup, and one a withdrawal decided has its points. */
it('only the planned match is said to lose its points', async () => {
  const page = elements(await CupManagement({ tournamentId: 'cup', variant: 'admin' }));
  expect(page.find((el) => el.type === CupActionsSection)?.props.unstartedMatches).toEqual(['Kari mot Per · Planlagt']);
});

/** #3174: one still being played is named only when the finish would end it as it stands. */
it.each([
  [undefined, 'Ikke avgjort: Selma mot Nina/Ola · Levert (hull 18 mangler slag). Avslutter du nå, gir matchen ingen poeng. Skal den telle, må hullet føres først. Er kortet levert, må du åpne det igjen.'],
  ['matches_not_submitted', 'Ikke avgjort:\n• I gang (4 hull mangler slag)\n• Selma mot Nina/Ola · Levert (hull 18 mangler slag)\nAvslutter du nå, gir matchene ingen poeng. Skal de telle, må hullene føres først. Er kortet levert, må du åpne det igjen.'],
])('the matches without a result, error %s', async (errorCode, text) => {
  const page = elements(await CupManagement({ tournamentId: 'cup', variant: 'admin', errorCode }));
  expect(page.find((el) => el.type === CupActionsSection)?.props.undecidedNote).toBe(text);
});

/** #3174: the round of 'a' is being played, and the page is only open to those who run the cup. */
it('a match its round started without is started when the page has been sent', async () => {
  after.mockClear();
  const page = elements(await CupManagement({ tournamentId: 'cup', variant: 'club' }));
  expect(page.find((el) => el.type === CupMatchList)?.props.leftBehind).toEqual(new Set(['a']));
  expect(startRestOfRound).not.toHaveBeenCalled();
  for (const [task] of after.mock.calls) await task();
  expect(startRestOfRound.mock.calls.map(([, roundId]) => roundId)).toEqual(['card']);
});
