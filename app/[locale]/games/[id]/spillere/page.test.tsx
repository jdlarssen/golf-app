import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { createAdminClientMock } from '@/lib/supabase/testing/adminClientMock';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/**
 * #3174: the players of a cup match deliver on the round it reads, so the state
 * line of the match reads the round. The rule is `rowOnRound` (roundBundle.test.ts).
 */
const { state } = vi.hoisted(() => ({ state: { source: null as string | null } }));

const player = (user_id: string, submitted_at: string | null = null) => ({
  user_id, submitted_at, submitted_by_user_id: null, marker_user_id: null, approved_at: null, withdrawn_at: null,
  team_number: 1, flight_number: 1, tee_box: null, users: { name: user_id, nickname: null },
});

vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => buildSupabaseMock([]) }));
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: () =>
    createAdminClientMock({ tokens: {}, respond: () => ({ data: [player('Kari', 'T1'), player('Ola', 'T1'), player('Nina')], error: null }) }).client,
}));
vi.mock('@/lib/admin/auth', () => ({ requireAdminOrCreator: async () => ({ userId: 'org', isAdmin: false }) }));
vi.mock('@/app/[locale]/admin/games/[id]/actions', () => ({
  adminWithdrawPlayer: vi.fn(), adminUndoWithdraw: vi.fn(), adminApproveScorecard: vi.fn(), reopenScorecard: vi.fn(),
}));
vi.mock('./actions', () => ({ cancelGameInvitation: vi.fn() }));
vi.mock('./CreatorRosterClient', () => ({ CreatorRosterClient: () => null }));
vi.mock('@/app/[locale]/games/guestPlayerActions', () => ({ sendGuestResult: vi.fn() }));
vi.mock('@/components/ui/AppShell', () => ({ AppShell: () => null }));
vi.mock('@/lib/games/getGameWithPlayers', () => ({
  getGameWithPlayers: async () => ({
    game: {
      id: 'g1', name: 'Singel 1', status: 'active', course_id: null, tournament_id: 'cup', source_game_id: state.source, is_round_card: false,
      require_peer_approval: false, game_mode: 'singles_matchplay', mode_config: { kind: 'singles_matchplay', team_size: 1 }, hole_from: 1, hole_to: 18,
    },
    players: [player('Kari'), player('Ola'), player('Nina', state.source ? null : 'T1')],
  }),
}));

import { ReopenScorecardButton } from '@/app/[locale]/admin/games/[id]/ReopenScorecardButton';
import CreatorSpillerePage from './page';

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elements(node.props.children as ReactNode)];
}

it.each([
  ['a match reads the deliveries of its round', 'round-1', ['Levert', 'Levert', 'Ikke levert'], 0],
  ['an ordinary game reads its own', null, ['Ikke levert', 'Ikke levert', 'Levert'], 1],
])('%s', async (_what, source, states, reopen) => {
  state.source = source;
  const page = elements(await CreatorSpillerePage({ params: Promise.resolve({ id: 'g1' }), searchParams: Promise.resolve({}) }));
  expect(page.filter((el) => el.props['data-testid'] === 'player-state').map((el) => el.props.children)).toEqual(states);
  // The card is opened on the round.
  expect(page.filter((el) => el.type === ReopenScorecardButton)).toHaveLength(reopen);
});
