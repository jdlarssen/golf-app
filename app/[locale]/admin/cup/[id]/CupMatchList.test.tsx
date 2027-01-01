import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CupRound } from '@/lib/cup/cupLive';
import type { CupMatchSummary } from '@/lib/cup/computeCupLeaderboard';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';

/**
 * Type C (#3174): the web's swap list has the same people as the app's: a guest
 * on the cup's list, and a signed-up player who is not the organiser's friend.
 * Who that is has its own suite (`cupSwapCandidates.test.ts`).
 */

const signedUp = (user_id: string, name: string, is_guest: boolean) => ({
  user_id,
  team_number: null,
  users: { name, nickname: null, is_guest, deleted_at: null, profile_completed_at: '2026-12-01' },
});
const admin = createAdminClientMock({
  respond: (op) =>
    op.table === 'tournament_participants'
      ? { data: [signedUp('selma', 'Selma', false), signedUp('jon', 'Jon', true), signedUp('ola', 'Ola', false)] }
      : { data: [] },
});
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => admin.client }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));
vi.mock('@/lib/admin/auth', () => ({ getRoleContext: async () => ({ userId: 'kari', isAdmin: false }) }));
vi.mock('@/lib/cup/actions', () => ({ swapCupMatchPlayer: vi.fn(), setFourballWithdrawalChoice: vi.fn() }));
vi.mock('@/lib/cup/getCupCandidatePlayers', () => ({
  getCupCandidatePlayers: async () => [{ id: 'ola', displayName: 'Ola', hcpIndex: 10, gender: 'mens' }],
}));

import { CupMatchList } from './CupMatchList';

const match = {
  gameId: 'match-1',
  sourceGameId: 'card-1',
  matchLabel: 'Singel 1',
  gameMode: 'singles_matchplay',
  status: 'scheduled',
  team1PlayerName: 'Aksel',
  team2PlayerName: 'Kari',
  team1UserIds: ['aksel'],
  team2UserIds: ['kari'],
} as unknown as CupMatchSummary;

const card = (n: number, userIds: string[]) =>
  ({
    gameId: `card-${n}`,
    label: `Gruppe ${n}`,
    players: userIds.map((userId) => ({ userId, team: 1, name: userId, nickname: null, withdrawnAt: null })),
    matches: [],
  }) as unknown as CupRound;

async function show(leftBehind: ReadonlySet<string> = new Set()) {
  render(
    await CupMatchList({
      tournamentId: 'cup',
      isClub: false,
      groupId: null,
      matches: [match],
      rounds: [card(1, ['aksel', 'kari']), card(2, ['ola'])],
      roster: { team1: [], team2: [] },
      team1Name: 'Nord',
      team2Name: 'Sør',
      cupActive: true,
      leftBehind,
    }),
  );
}

async function openSwap() {
  await show();
  fireEvent.click(screen.getByTestId('cup-swap-open-match-1'));
  return screen.getByTestId('cup-swap-in-match-1') as HTMLSelectElement;
}

/** #3174: on a club's cup page a match that is not finished opens for those the game page lets in. */
describe('the match card on a club’s cup page', () => {
  const href = async (status: string, viewer: { id: string; isAdmin: boolean }) => {
    render(
      await CupMatchList({
        tournamentId: 'cup',
        isClub: true,
        groupId: 'klubb',
        matches: [{ ...match, status, result: null, createdBy: 'siri' } as CupMatchSummary],
        rounds: [],
        roster: { team1: [], team2: [] },
        team1Name: 'Nord',
        team2Name: 'Sør',
        cupActive: true,
        leftBehind: new Set(),
        viewer,
      }),
    );
    return screen.queryByRole('link', { name: /Singel 1/ })?.getAttribute('href') ?? null;
  };
  const LEADERBOARD = '/games/match-1/leaderboard?from=/klubber/klubb/cup/cup';

  it.each([
    ['siri', false, 'scheduled', '/games/match-1'],
    ['siri', false, 'active', '/games/match-1'],
    ['kari', false, 'active', '/games/match-1'],
    ['kari', false, 'finished', '/games/match-1'],
    ['admin', true, 'scheduled', '/admin/games/match-1'],
    ['styrer', false, 'scheduled', null],
    ['styrer', false, 'active', null],
    ['styrer', false, 'finished', LEADERBOARD],
  ])('%s (admin: %s), a match that is %s: %s', async (id, isAdmin, status, expected) => {
    expect(await href(status, { id, isAdmin })).toBe(expected);
  });
});

beforeEach(() => admin.reset());

describe('CupMatchList', () => {
  it('everyone on the cup’s list can be picked, the free ones first, and the one in another group says so', async () => {
    const select = await openSwap();
    expect([...select.options].map((option) => option.text)).toEqual(['Jon', 'Selma', 'Ola (Gruppe 2)']);
    expect(select.value).toBe('jon');
  });

  it('a match its round started without has no swap (#3174)', async () => {
    await show(new Set(['match-1']));
    expect(screen.queryByTestId('cup-swap-open-match-1')).toBeNull();
  });
});
