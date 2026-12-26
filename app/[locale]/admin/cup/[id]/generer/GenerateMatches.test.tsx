import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Type C (#3174): the page says that the cup has a built round already, since the
 * matches made here come on top of it. The wizard has its own suite.
 */

const state = vi.hoisted(() => ({ rounds: [] as { matches: unknown[] }[] }));
vi.mock('@/lib/supabase/server', () => ({ getServerClient: async () => ({}) }));
vi.mock('@/lib/supabase/admin', () => ({ getAdminClient: () => ({}) }));
vi.mock('@/lib/admin/auth', () => ({ getRoleContext: async () => ({ userId: 'kari', isAdmin: false }) }));
vi.mock('@/components/ui/AdminShell', () => ({ AdminShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/components/ui/TopBar', () => ({ TopBar: () => null }));
vi.mock('./GenerateMatchesWizard', () => ({ GenerateMatchesWizard: () => <div data-testid="wizard" /> }));
vi.mock('@/lib/cup/getCupSnapshot', () => ({
  getCupSnapshot: async () => ({
    tournament: { id: 'cup', name: 'Vårcupen', status: 'draft', group_id: null, team_1_name: 'Skog', team_2_name: 'Sjø' },
    rounds: state.rounds,
  }),
}));
vi.mock('@/lib/cup/loadCupGenerateInput', () => ({
  loadCupGenerateInput: async () => ({ participants: [{ id: 'kari' }], selectedTee: { id: 'tee', name: 'Gul' }, customSessions: [] }),
}));

import { GenerateMatches } from './GenerateMatches';

const show = async () => render(await GenerateMatches({ tournamentId: 'cup', variant: 'admin' }));

beforeEach(() => {
  state.rounds = [];
});

describe('GenerateMatches', () => {
  it('a cup with two scorecards: how many matches the round has, above the wizard', async () => {
    state.rounds = [{ matches: Array(6).fill({}) }, { matches: Array(6).fill({}) }];
    await show();
    expect(screen.getByTestId('cup-has-round')).toHaveTextContent(
      'Cupen har allerede en runde med 12 matcher. Matchene du lager her, kommer i tillegg. Runden endrer du i appen.',
    );
    expect(screen.getByTestId('wizard')).toBeInTheDocument();
  });

  it('a cup without a round says nothing', async () => {
    await show();
    expect(screen.queryByTestId('cup-has-round')).toBeNull();
    expect(screen.getByTestId('wizard')).toBeInTheDocument();
  });
});
