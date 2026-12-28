import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildSupabaseMock } from '@/tests/serverActionMocks';

/** Type C (docs/test-discipline.md): the list says that a round already made keeps its players. */

const { snapshot } = vi.hoisted(() => ({ snapshot: vi.fn() }));
vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => buildSupabaseMock([{ data: [] }, { data: null }]) }));
vi.mock('@/lib/admin/auth', () => ({ getRoleContext: async () => ({ userId: 'u1', isAdmin: false }) }));
vi.mock('@/lib/cup/getCupCandidatePlayers', () => ({ getCupCandidatePlayers: async () => [] }));
vi.mock('@/lib/cup/getCupSnapshot', () => ({ getCupSnapshot: snapshot }));
vi.mock('./CupParticipantsList', () => ({ CupParticipantsList: () => null }));

import { CupParticipants } from './CupParticipants';

describe('CupParticipants (#3174)', () => {
  it.each([[0, false], [1, true]])('%s round cards: the note shows is %s', async (cards, shown) => {
    snapshot.mockResolvedValue({
      tournament: { name: 'Høstcupen', status: 'draft', group_id: null, team_1_name: 'Furu', team_2_name: 'Gran' },
      rounds: Array.from({ length: cards }, () => ({})),
    });
    render(await CupParticipants({ tournamentId: 'c1', variant: 'admin' }));
    expect(screen.queryByTestId('cup-round-made') !== null).toBe(shown);
    // The teams are set in the setup by then.
    expect(screen.getByText(/Meld på spillerne i Furu mot Gran\./)).toBeInTheDocument();
    expect(screen.queryByText(/når du genererer matcher/) !== null).toBe(!shown);
  });
});
