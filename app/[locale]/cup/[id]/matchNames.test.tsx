import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { createTranslator } from 'next-intl';
import { expect, it, vi } from 'vitest';
import en from '@/messages/en.json';

/** #3174: the stored name is Norwegian, and an English page has it in English. */

vi.mock('next-intl/server', () => ({
  getLocale: async () => 'en',
  getTranslations: async (namespace: 'cup') => createTranslator({ locale: 'en', messages: en, namespace }),
}));
vi.mock('next/server', () => ({ after: () => {} }));
vi.mock('@/lib/auth/userId', () => ({ getProxyVerifiedUserId: async () => 'kari' }));
vi.mock('@/lib/cup/cupPageAccess', () => ({ canViewCupPage: async () => true }));
vi.mock('@/lib/notifications/markRead', () => ({ markReadOnVisit: () => {} }));

const MATCH = {
  gameId: 'a', matchLabel: 'Best ball · hull 4–6', gameMode: 'fourball_matchplay', holes: { from: 4, to: 6 },
  team1PlayerName: 'Kari', team2PlayerName: 'Per', team1UserIds: ['kari'], team2UserIds: ['per'],
  status: 'finished', result: null, pointsTeam1: 1, pointsTeam2: 0, withdrawal: null,
};
vi.mock('@/lib/cup/getCupSnapshot', () => ({
  getCupSnapshot: async () => ({
    tournament: { id: 'cup', name: 'The cup', status: 'finished', group_id: null, points_to_win: 2, team_1_name: 'Red', team_2_name: 'Blue' },
    leaderboard: {
      matches: [MATCH, { ...MATCH, gameId: 'b', matchLabel: 'Singel 2', gameMode: 'singles_matchplay' }],
      finishedMatches: 2, team1Points: 1, team2Points: 0, winner: 1, sideAwardPoints: { team1: 0, team2: 0 },
    },
    roster: { team1: [], team2: [] },
    roundCards: [{ ...MATCH, gameId: 'card', matchLabel: 'Gruppe 1', gameMode: undefined, isRoundCard: true, status: 'active' }],
    rounds: [],
    sideAwards: [],
    performanceInputs: [],
  }),
}));

vi.mock('@/lib/cup/cupWithdrawalContext', () => {
  const view = (gameId: string, from: number, to: number) => ({
    gameId, matchLabel: `Singel · hull ${from}–${to}`, gameMode: 'singles_matchplay', holes: { from, to },
    status: 'scheduled', scheduledTeeOffAt: null, canPlayOn: false, playOn: false, partnerName: null,
    alreadyWithdrawn: false, outcome: { outcome: 'halved' }, stopsSharedRound: false,
  });
  return {
    loadCupWithdrawalContext: async () => ({
      tournament: { id: 'cup', name: 'The cup', status: 'active', group_id: null, team_1_name: 'Red', team_2_name: 'Blue' },
      player: { userId: 'kari', name: 'Kari' },
      pending: [view('a', 1, 9)],
      untouched: [view('b', 10, 18)],
      decided: [],
    }),
  };
});
vi.mock('@/lib/cup/withdrawalFormActions', () => ({ submitCupWithdrawal: () => {}, submitUndoCupWithdrawal: () => {}, submitSelfCupWithdrawal: () => {} }));

const REPORTED = [{ gameId: 'card', matchLabel: 'Gruppe 1' }, { gameId: 'a', matchLabel: 'Best ball · hull 4–6' }, { gameId: 'c', matchLabel: null }];
vi.mock('@/lib/cup/loadCupSideReports', () => ({
  loadCupSideReports: async () => ({
    slots: [{ kind: 'ld', holeNumber: 5, lines: REPORTED.map((match) => ({ ...match, name: 'Kari', distanceM: null })), missing: REPORTED }],
    gir: [{ holeNumber: 7, missing: REPORTED }],
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));

import { CupActionsSection } from '@/app/[locale]/admin/cup/[id]/CupActionsSection';
import { CupManagement } from '@/app/[locale]/admin/cup/[id]/CupManagement';
import { SideAwardsPanel } from '@/app/[locale]/admin/cup/[id]/SideAwardsPanel';
import { CupWithdrawConfirm } from '@/app/[locale]/admin/cup/[id]/trekk/CupWithdrawConfirm';
import PublicCupPage from './page';
import CupResultsPage from './resultater/page';
import CupWithdrawPage from './trekk/page';

function strings(node: ReactNode): string[] {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(strings);
  return isValidElement(node) ? strings((node as ReactElement<{ children?: ReactNode }>).props.children) : [];
}

function propsOf(node: ReactNode, type: unknown): Record<string, unknown> | undefined {
  if (Array.isArray(node)) return node.map((child) => propsOf(child, type)).find(Boolean);
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  return node.type === type ? node.props : propsOf(node.props.children as ReactNode, type);
}

const params = Promise.resolve({ id: '00000000-0000-4000-8000-000000000001' });

it.each([
  ['the cup page', () => PublicCupPage({ params, searchParams: Promise.resolve({}) })],
  ['the result page', () => CupResultsPage({ params })],
])('%s in English', async (_what, page) => {
  const text = strings(await page());
  expect(text).toContain('Best ball · holes 4–6');
  expect(text).toContain('Singles 2');
  expect(text).not.toContain(MATCH.matchLabel);
});

it.each([
  ['the player', () => CupWithdrawPage({ params, searchParams: Promise.resolve({}) })],
  ['the organiser', () => CupWithdrawConfirm({ tournamentId: 'cup', userId: 'kari', variant: 'admin' })],
])('the withdrawal page in English: %s', async (_who, page) => {
  const text = strings(await page()).join('\n');
  expect(text).toContain('Singles · holes 1–9 · ');
  expect(text).toContain('Singles · holes 10–18');
});

it('the organiser\'s page in English: the matches and the group scorecards that reported a side award', async () => {
  const page = await CupManagement({ tournamentId: 'cup', variant: 'admin' });
  const names = ['Group 1', 'Best ball · holes 4–6', null];
  const reports = propsOf(page, SideAwardsPanel)?.sideReports as {
    slots: { lines: { matchLabel: string | null }[]; missing: { matchLabel: string | null }[] }[];
    gir: { missing: { matchLabel: string | null }[] }[];
  };
  for (const list of [reports.slots[0].lines, reports.slots[0].missing, reports.gir[0].missing]) {
    expect(list.map((match) => match.matchLabel)).toEqual(names);
  }
  expect(propsOf(page, CupActionsSection)?.failedMatchesList).toBe('Group 1');
});
